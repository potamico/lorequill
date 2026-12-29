import { GitError, type GitBinary } from "./git-process";

/*
 * Local Git operations of `Get Latest Changes` and `Clean Up After Merge` (#70). They work with
 * any remote: nothing here talks to a host. Every change of a branch is a fast-forward or an
 * atomic ref update against the expected old commit, so no commit and no local change is lost.
 */

// Control characters are rejected on purpose, like Git does for ref names.
const REF_PART =
  // eslint-disable-next-line no-control-regex
  /^(?!.*\.\.)(?!-)(?!.*\/\/)(?!\/)(?!.*\/$)(?!.*\.lock$)[^\s~^:?*[\\\x00-\x1f\x7f]+$/;

/** Whether `name` can be used in a ref name, as a branch (`feature/x`) or a remote (`origin`). */
export function isSafeRefName(name: string, allowSlash = true): boolean {
  return REF_PART.test(name) && (allowSlash || !name.includes("/"));
}

/** How a local branch relates to the commit it should follow. */
export type BranchRelation =
  /** Both point at the same commit. */
  | "same"
  /** The target has commits that the branch does not have; a fast-forward updates it. */
  | "behind"
  /** The branch has commits that the target does not have. */
  | "ahead"
  /** Both have commits that the other does not have. */
  | "diverged";

/** The commit a ref points to, or `undefined` if it does not exist. */
export async function resolveCommit(
  git: GitBinary,
  ref: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const result = await git.run(
    ["rev-parse", "-q", "--verify", "--end-of-options", `${ref}^{commit}`],
    { signal },
  );
  return result.exitCode === 0 ? result.stdout.toString("utf8").trim() : undefined;
}

async function isAncestor(
  git: GitBinary,
  ancestor: string,
  descendant: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const result = await git.run(["merge-base", "--is-ancestor", ancestor, descendant], { signal });
  if (result.exitCode === 0 || result.exitCode === 1) {
    return result.exitCode === 0;
  }
  throw new GitError("git merge-base failed.", ["merge-base"], result.exitCode, result.stderr);
}

/** How the commit `local` relates to the commit `target`. */
export async function relationOf(
  git: GitBinary,
  local: string,
  target: string,
  signal?: AbortSignal,
): Promise<BranchRelation> {
  if (local === target) {
    return "same";
  }
  if (await isAncestor(git, local, target, signal)) {
    return "behind";
  }
  return (await isAncestor(git, target, local, signal)) ? "ahead" : "diverged";
}

/**
 * Whether every change of `tip` is already in `base`: `tip` is an ancestor of `base` (merged with
 * a merge commit or a fast-forward), or merging `tip` into `base` would not change `base`'s tree
 * (squashed or rebased on any host). Only reads; `git merge-tree` writes no ref, index, or file.
 * Without `merge-tree --write-tree` (Git before 2.38), only the first case is recognized.
 */
export async function isContainedIn(
  git: GitBinary,
  tip: string,
  base: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (await isAncestor(git, tip, base, signal)) {
    return true;
  }
  const merged = await git.run(["merge-tree", "--write-tree", "--no-messages", base, tip], {
    signal,
  });
  if (merged.exitCode !== 0) {
    // 1: the merge has conflicts, so `tip` has changes that `base` does not; other codes: no
    // support for --write-tree. Either way, containment is not proven.
    return false;
  }
  const tree = merged.stdout.toString("utf8").split("\n")[0]?.trim();
  return tree !== undefined && tree === (await resolveCommitTree(git, base, signal));
}

async function resolveCommitTree(
  git: GitBinary,
  commit: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const result = await git.run(
    ["rev-parse", "-q", "--verify", "--end-of-options", `${commit}^{tree}`],
    { signal },
  );
  return result.exitCode === 0 ? result.stdout.toString("utf8").trim() : undefined;
}

/**
 * The branch the remote names as its default (`refs/remotes/<remote>/HEAD`, set by `git clone`),
 * or `undefined`.
 */
export async function remoteDefaultBranch(
  git: GitBinary,
  remote: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  if (!isSafeRefName(remote, false)) {
    return undefined;
  }
  const prefix = `refs/remotes/${remote}/`;
  const result = await git.run(["symbolic-ref", "-q", `${prefix}HEAD`], { signal });
  const ref = result.stdout.toString("utf8").trim();
  if (result.exitCode !== 0 || !ref.startsWith(prefix)) {
    return undefined;
  }
  const branch = ref.slice(prefix.length);
  return isSafeRefName(branch) ? branch : undefined;
}

/** Fast-forwards may update many files and run the `post-merge` hook. */
const FAST_FORWARD_TIMEOUT_MS = 10 * 60 * 1000;

export type FastForwardResult =
  | { readonly kind: "updated" }
  /** Git refused, for example because local changes would be overwritten; nothing changed. */
  | { readonly kind: "refused"; readonly detail: string }
  /** `HEAD` is no longer the expected branch and commit; nothing was done. */
  | { readonly kind: "changed" };

/**
 * Fast-forwards the checked-out `branch` from `expected` to `target`, updating the working tree
 * like `git merge --ff-only`: Git refuses rather than overwrite local changes, and never creates
 * a merge commit. Git runs the repository's `post-merge` hook, as on the command line.
 */
export async function fastForwardHead(
  git: GitBinary,
  branch: string,
  expected: string,
  target: string,
  signal?: AbortSignal,
): Promise<FastForwardResult> {
  const head = await git.run(["symbolic-ref", "-q", "HEAD"], { signal });
  if (
    head.stdout.toString("utf8").trim() !== `refs/heads/${branch}` ||
    (await resolveCommit(git, "HEAD", signal)) !== expected
  ) {
    return { kind: "changed" };
  }
  const output = await git.run(["merge", "--ff-only", "--no-edit", "--quiet", target], {
    timeoutMs: FAST_FORWARD_TIMEOUT_MS,
    ...(signal ? { signal } : {}),
  });
  if ((await resolveCommit(git, "HEAD", signal)) === target) {
    return { kind: "updated" };
  }
  return { kind: "refused", detail: output.stderr };
}

/**
 * Moves a branch that is not checked out from `expected` to `target`, atomically: if the branch
 * moved in the meantime, nothing happens. Returns whether it was moved.
 */
export async function moveBranch(
  git: GitBinary,
  branch: string,
  expected: string,
  target: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (!isSafeRefName(branch)) {
    return false;
  }
  const result = await git.run(
    ["update-ref", "-m", "lorequill: get latest changes", `refs/heads/${branch}`, target, expected],
    { signal },
  );
  return result.exitCode === 0;
}

/**
 * Creates the local branch `branch` at `remote/branch`, following it as its upstream. Returns
 * whether it was created; an existing branch is never changed.
 */
export async function createTrackingBranch(
  git: GitBinary,
  branch: string,
  remote: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (!isSafeRefName(branch) || !isSafeRefName(remote, false)) {
    return false;
  }
  const result = await git.run(
    ["branch", "--quiet", "--track", branch, `refs/remotes/${remote}/${branch}`],
    { signal },
  );
  return result.exitCode === 0;
}

/**
 * Deletes the local branch `branch` if it still points at `expected`, atomically, and removes its
 * configuration (such as its upstream). The commits stay in the repository. Returns whether it
 * was deleted.
 */
export async function deleteBranch(
  git: GitBinary,
  branch: string,
  expected: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (!isSafeRefName(branch)) {
    return false;
  }
  const result = await git.run(["update-ref", "-d", `refs/heads/${branch}`, expected], { signal });
  if (result.exitCode !== 0) {
    return false;
  }
  // Exit code 128 when the branch had no configuration; that is fine.
  await git.run(["config", "--remove-section", `branch.${branch}`], { signal });
  return true;
}
