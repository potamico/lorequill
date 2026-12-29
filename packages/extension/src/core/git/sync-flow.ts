import { PushError, type PushFailure, type RemoteFacts } from "../host/submit";
import type { GitBinary } from "./git-process";
import type { Head } from "./repository";
import {
  createTrackingBranch,
  deleteBranch,
  fastForwardHead,
  isContainedIn,
  isSafeRefName,
  moveBranch,
  relationOf,
  remoteDefaultBranch,
  resolveCommit,
  type BranchRelation,
} from "./sync";

/** What is known locally before getting changes or cleaning up. */
export interface SyncFacts {
  readonly head: Head;
  /** `review.base_branch` of the profile. */
  readonly baseBranch?: string | undefined;
  readonly conflicted: boolean;
  readonly remotes: readonly RemoteFacts[];
  /** The upstream of the current branch, if it has one. */
  readonly upstream?: { readonly remote: string; readonly name: string } | undefined;
}

/** Remote operations and questions, provided by the editor or by tests. No host is involved. */
export interface SyncPorts {
  readonly git: GitBinary;
  /** Asks the author to choose among several remotes; `undefined` when cancelled. */
  chooseRemote(remotes: readonly RemoteFacts[]): Promise<string | undefined>;
  /** Fetches every branch of the remote. Throws a {@link PushError}. */
  fetch(remote: string): Promise<void>;
  /** Checks out an existing local branch without discarding anything. Throws with Git's text. */
  checkout(branch: string): Promise<void>;
}

export type SyncBlockReason =
  | "detached-head"
  | "unborn-branch"
  | "conflicts"
  | "no-remote"
  | "unsafe-name"
  /** No `review.base_branch`, and the remote names no default branch. */
  | "unknown-base"
  /** The base branch does not exist on the remote. */
  | "no-base";

interface Blocked {
  readonly kind: "blocked";
  readonly reason: SyncBlockReason;
  readonly base?: string;
}
interface FetchFailed {
  readonly kind: "fetch-failed";
  readonly failure: PushFailure;
  readonly detail: string;
}

/** What happened to one branch. */
export type BranchUpdate =
  /** Already at the remote's state. */
  | { readonly kind: "up-to-date" }
  /** Fast-forwarded by this many commits. */
  | { readonly kind: "updated"; readonly commits: number }
  /** Has commits that are not on the remote: left as it is. */
  | { readonly kind: "ahead" }
  /** Has commits that are not on the remote, and the remote has others: left as it is. */
  | { readonly kind: "diverged" }
  /** Git refused the fast-forward, because local changes would be overwritten; unchanged. */
  | { readonly kind: "refused"; readonly detail: string }
  /** The branch moved while Lorequill worked; unchanged. */
  | { readonly kind: "changed" };

export type GetLatestOutcome =
  | Blocked
  | FetchFailed
  | { readonly kind: "cancelled" }
  | {
      readonly kind: "done";
      readonly base: string;
      /** The local base branch; `undefined` if there is none. */
      readonly baseUpdate?: BranchUpdate;
      /** The current branch, when it is not the base branch and has an upstream. */
      readonly branch?: { readonly name: string; readonly update: BranchUpdate };
      /** The current branch's changes are on the base branch: Clean Up After Merge applies. */
      readonly merged: boolean;
    };

export type CleanUpOutcome =
  | Blocked
  | FetchFailed
  | { readonly kind: "cancelled" }
  /** The current branch is the base branch: there is nothing to clean up. */
  | { readonly kind: "on-base"; readonly base: string }
  /** The branch's changes are not (all) on the base branch; nothing was changed. */
  | { readonly kind: "not-merged"; readonly branch: string; readonly base: string }
  /** Switching to the base branch failed; nothing was deleted. */
  | { readonly kind: "checkout-failed"; readonly base: string; readonly detail: string }
  | {
      readonly kind: "cleaned";
      readonly branch: string;
      readonly base: string;
      readonly baseUpdate: BranchUpdate;
      /** `false` if the branch moved meanwhile and was kept. */
      readonly deleted: boolean;
    };

/** The plan of a clean-up, confirmed by the author before anything changes. */
export interface CleanUpPlan {
  readonly branch: string;
  readonly base: string;
  readonly remote: string;
}

interface Target {
  readonly remote: RemoteFacts;
  readonly base: string;
  /** The commit of `remote/base` after fetching. */
  readonly remoteBase: string;
}

/** Checks the state and fetches; resolves the remote and the base branch. */
async function prepare(
  facts: SyncFacts,
  ports: SyncPorts,
): Promise<
  | Blocked
  | FetchFailed
  | { readonly kind: "cancelled" }
  | (Target & { readonly kind: "ready"; readonly head: Head & { kind: "branch" } })
> {
  const { head } = facts;
  if (head.kind === "detached") {
    return { kind: "blocked", reason: "detached-head" };
  }
  if (head.kind === "unborn") {
    return { kind: "blocked", reason: "unborn-branch" };
  }
  if (facts.conflicted) {
    return { kind: "blocked", reason: "conflicts" };
  }
  if (facts.remotes.length === 0) {
    return { kind: "blocked", reason: "no-remote" };
  }
  const remoteName =
    facts.remotes.find(({ name }) => name === facts.upstream?.remote)?.name ??
    facts.remotes.find(({ name }) => name === "origin")?.name ??
    (facts.remotes.length === 1 ? facts.remotes[0]?.name : await ports.chooseRemote(facts.remotes));
  const remote = facts.remotes.find(({ name }) => name === remoteName);
  if (!remote) {
    return { kind: "cancelled" };
  }
  if (!isSafeRefName(remote.name, false) || !isSafeRefName(head.branch)) {
    return { kind: "blocked", reason: "unsafe-name" };
  }

  try {
    await ports.fetch(remote.name);
  } catch (error) {
    const failure = error instanceof PushError ? error : new PushError("failed");
    return { kind: "fetch-failed", failure: failure.kind, detail: failure.detail };
  }

  const base = facts.baseBranch ?? (await remoteDefaultBranch(ports.git, remote.name));
  if (base === undefined) {
    return { kind: "blocked", reason: "unknown-base" };
  }
  if (!isSafeRefName(base)) {
    return { kind: "blocked", reason: "unsafe-name" };
  }
  const remoteBase = await resolveCommit(ports.git, `refs/remotes/${remote.name}/${base}`);
  if (remoteBase === undefined) {
    return { kind: "blocked", reason: "no-base", base };
  }
  return { kind: "ready", head, remote, base, remoteBase };
}

async function countCommits(git: GitBinary, from: string, to: string): Promise<number> {
  const output = await git.run(["rev-list", "--count", `${from}..${to}`]);
  return Number.parseInt(output.stdout.toString("utf8").trim(), 10) || 0;
}

/** Fast-forwards the checked-out branch to `target` if it is behind; else reports why not. */
async function updateHead(
  git: GitBinary,
  branch: string,
  local: string,
  target: string,
): Promise<BranchUpdate> {
  const relation = await relationOf(git, local, target);
  if (relation !== "behind") {
    return notBehind(relation);
  }
  const commits = await countCommits(git, local, target);
  const result = await fastForwardHead(git, branch, local, target);
  return result.kind === "updated" ? { kind: "updated", commits } : result;
}

/** Moves a branch that is not checked out to `target` if it is behind; else reports why not. */
async function updateOther(
  git: GitBinary,
  branch: string,
  local: string,
  target: string,
): Promise<BranchUpdate> {
  const relation = await relationOf(git, local, target);
  if (relation !== "behind") {
    return notBehind(relation);
  }
  const commits = await countCommits(git, local, target);
  return (await moveBranch(git, branch, local, target))
    ? { kind: "updated", commits }
    : { kind: "changed" };
}

function notBehind(relation: Exclude<BranchRelation, "behind">): BranchUpdate {
  return relation === "same" ? { kind: "up-to-date" } : { kind: relation };
}

/**
 * `Get Latest Changes` (#70): fetches the remote and brings the local base branch to its state,
 * by fast-forward only. On another branch, the base branch is moved without checking it out, and
 * the current branch is fast-forwarded to its upstream if someone else pushed to it. A branch with
 * commits that the remote does not have is never changed, and Git refuses rather than overwrite
 * local changes. Works with any Git remote.
 */
export async function getLatest(facts: SyncFacts, ports: SyncPorts): Promise<GetLatestOutcome> {
  const ready = await prepare(facts, ports);
  if (ready.kind !== "ready") {
    return ready;
  }
  const { git } = ports;
  const { head, base, remoteBase, remote } = ready;

  if (head.branch === base) {
    return {
      kind: "done",
      base,
      baseUpdate: await updateHead(git, base, head.commit, remoteBase),
      merged: false,
    };
  }

  const localBase = await resolveCommit(git, `refs/heads/${base}`);
  const baseUpdate =
    localBase === undefined ? undefined : await updateOther(git, base, localBase, remoteBase);

  let branch: { name: string; update: BranchUpdate } | undefined;
  const upstream = facts.upstream;
  if (upstream?.remote === remote.name && isSafeRefName(upstream.name)) {
    const remoteBranch = await resolveCommit(git, `refs/remotes/${remote.name}/${upstream.name}`);
    if (remoteBranch !== undefined) {
      branch = {
        name: head.branch,
        update: await updateHead(git, head.branch, head.commit, remoteBranch),
      };
    }
  }

  // Only a branch that was pushed can have been merged; a new local branch without commits of
  // its own is also contained in the base branch, but there is nothing to clean up.
  const tip = (await resolveCommit(git, "HEAD")) ?? head.commit;
  const merged = branch !== undefined && (await isContainedIn(git, tip, remoteBase));
  return {
    kind: "done",
    base,
    ...(baseUpdate ? { baseUpdate } : {}),
    ...(branch ? { branch } : {}),
    merged,
  };
}

/**
 * `Clean Up After Merge` (#70): when every change of the current branch is on the remote base
 * branch, switches to the base branch, brings it up to date, and deletes the local branch. Git
 * itself proves the merge: the branch is contained in the remote base branch, also when it was
 * squashed or rebased ({@link isContainedIn}). Nothing is deleted without that proof and the
 * author's consent, the remote branch is never touched, and a branch
 * that moved meanwhile is kept. Works with any Git remote.
 */
export async function cleanUp(
  facts: SyncFacts,
  ports: SyncPorts & { confirm(plan: CleanUpPlan): Promise<boolean> },
): Promise<CleanUpOutcome> {
  const ready = await prepare(facts, ports);
  if (ready.kind !== "ready") {
    return ready;
  }
  const { git } = ports;
  const { head, base, remoteBase, remote } = ready;
  if (head.branch === base) {
    return { kind: "on-base", base };
  }

  const tip = head.commit;
  if (!(await isContainedIn(git, tip, remoteBase))) {
    return { kind: "not-merged", branch: head.branch, base };
  }

  const confirmed = await ports.confirm({ branch: head.branch, base, remote: remote.name });
  if (!confirmed) {
    return { kind: "cancelled" };
  }

  if ((await resolveCommit(git, `refs/heads/${base}`)) === undefined) {
    await createTrackingBranch(git, base, remote.name);
  }
  try {
    await ports.checkout(base);
  } catch (error) {
    return { kind: "checkout-failed", base, detail: errorDetail(error) };
  }
  const localBase = await resolveCommit(git, "HEAD");
  const baseUpdate =
    localBase === undefined
      ? ({ kind: "changed" } as const)
      : await updateHead(git, base, localBase, remoteBase);
  const deleted = await deleteBranch(git, head.branch, tip);
  return { kind: "cleaned", branch: head.branch, base, baseUpdate, deleted };
}

function errorDetail(error: unknown): string {
  if (typeof error === "object" && error !== null && "stderr" in error) {
    return String(error.stderr).trim().slice(0, 2000);
  }
  return error instanceof Error ? error.message : "";
}

/** The log code of an outcome: its kind, or the reason it was blocked. */
export type SyncLogCode = GetLatestOutcome["kind"] | CleanUpOutcome["kind"] | SyncBlockReason;

export function syncLogCode(outcome: GetLatestOutcome | CleanUpOutcome): SyncLogCode {
  return outcome.kind === "blocked" ? outcome.reason : outcome.kind;
}
