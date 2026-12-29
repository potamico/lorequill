import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { gitEnvironment, GitBinary } from "../../src/core/git/git-process";
import { readHead } from "../../src/core/git/repository";
import { isContainedIn, isSafeRefName, relationOf } from "../../src/core/git/sync";
import {
  cleanUp,
  getLatest,
  type CleanUpPlan,
  type SyncFacts,
  type SyncPorts,
} from "../../src/core/git/sync-flow";

const ISOLATED = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

/** Each test runs Git dozens of times; on Windows, every Git process takes much longer to start. */
const GIT_TEST_TIMEOUT_MS = 60_000;

interface Clone {
  readonly root: string;
  git(...args: string[]): string;
  commit(file: string, text: string, message?: string): string;
}

let parents: string[] = [];

afterEach(async () => {
  await Promise.all(
    parents.map((parent) =>
      rm(parent, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }),
    ),
  );
  parents = [];
}, GIT_TEST_TIMEOUT_MS);

function run(cwd: string, args: readonly string[]): string {
  return execFileSync("git", args, {
    cwd,
    env: { ...gitEnvironment(), ...ISOLATED },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function clone(parent: string, name: string): Clone {
  run(parent, ["clone", "-q", "remote.git", name]);
  const root = join(parent, name);
  const git = (...args: string[]): string => run(root, args);
  git("config", "user.name", "Lorequill Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "core.autocrlf", "false");
  return {
    root,
    git,
    commit(file, text, message = `edit ${file}`) {
      writeFileSync(join(root, file), text);
      git("add", "--", file);
      git("commit", "-q", "--no-verify", "-m", message);
      return git("rev-parse", "HEAD");
    },
  };
}

/** A bare remote with one commit on main, the author's clone, and a clone for everyone else. */
async function setup(): Promise<{ local: Clone; other: Clone }> {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "lq-sync-")));
  parents.push(parent);
  run(parent, ["init", "-q", "--bare", "-b", "main", "remote.git"]);
  const seed = clone(parent, "seed");
  seed.commit("a.md", "# A\n\nline 1\n", "initial");
  seed.git("push", "-q", "origin", "main");
  return { local: clone(parent, "local"), other: clone(parent, "other") };
}

async function facts(local: Clone, overrides: Partial<SyncFacts> = {}): Promise<SyncFacts> {
  let upstream: SyncFacts["upstream"];
  try {
    const name = local.git("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}");
    const [remote = "", ...rest] = name.split("/");
    upstream = { remote, name: rest.join("/") };
  } catch {
    upstream = undefined;
  }
  return {
    head: await readHead(new GitBinary("git", local.root)),
    conflicted: false,
    remotes: [{ name: "origin", url: join(local.root, "..", "remote.git") }],
    upstream,
    ...overrides,
  };
}

function ports(local: Clone, confirm = true) {
  const asked: CleanUpPlan[] = [];
  const value: SyncPorts & { confirm(plan: CleanUpPlan): Promise<boolean> } = {
    git: new GitBinary("git", local.root),
    chooseRemote: (remotes) => Promise.resolve(remotes[0]?.name),
    fetch: (remote) => {
      local.git("fetch", "-q", remote);
      return Promise.resolve();
    },
    checkout: (branch) => {
      local.git("checkout", "-q", branch);
      return Promise.resolve();
    },
    confirm: (plan) => {
      asked.push(plan);
      return Promise.resolve(confirm);
    },
  };
  return { ports: value, asked };
}

const branchOf = (clone: Clone): string => clone.git("branch", "--show-current");
const commitOf = (clone: Clone, ref: string): string => clone.git("rev-parse", ref);
const hasBranch = (clone: Clone, branch: string): boolean => {
  try {
    clone.git("rev-parse", "-q", "--verify", `refs/heads/${branch}`);
    return true;
  } catch {
    return false;
  }
};

/** The author pushes a branch with one page commit, as Submit for Review does. */
function pushedBranch(local: Clone, branch: string, file = "b.md"): string {
  local.git("checkout", "-q", "-b", branch);
  const tip = local.commit(file, `# ${file}\n`, `docs: ${file}`);
  local.git("push", "-q", "-u", "origin", branch);
  return tip;
}

/** Someone squash-merges `branch` into main on the remote. */
function squashMerge(other: Clone, branch: string): void {
  other.git("fetch", "-q", "origin");
  other.git("checkout", "-q", "main");
  other.git("merge", "-q", "--ff-only", "origin/main");
  other.git("merge", "-q", "--squash", `origin/${branch}`);
  other.git("commit", "-q", "--no-verify", "-m", `Squashed ${branch}`);
  other.git("push", "-q", "origin", "main");
}

describe("getLatest", { timeout: GIT_TEST_TIMEOUT_MS }, () => {
  it("fast-forwards the checked-out base branch and updates its files", async () => {
    const { local, other } = await setup();
    other.commit("c.md", "# C\n");
    other.git("push", "-q", "origin", "main");

    const outcome = await getLatest(await facts(local), ports(local).ports);
    expect(outcome).toEqual({
      kind: "done",
      base: "main",
      baseUpdate: { kind: "updated", commits: 1 },
      merged: false,
    });
    expect(await readFile(join(local.root, "c.md"), "utf8")).toBe("# C\n");
    expect(commitOf(local, "main")).toBe(commitOf(other, "main"));

    const again = await getLatest(await facts(local), ports(local).ports);
    expect(again).toMatchObject({ baseUpdate: { kind: "up-to-date" } });
  });

  it("keeps uncommitted changes and refuses rather than overwrite them", async () => {
    const { local, other } = await setup();
    other.commit("a.md", "# A\n\nfrom someone else\n");
    other.git("push", "-q", "origin", "main");
    const before = commitOf(local, "HEAD");
    await writeFile(join(local.root, "a.md"), "# A\n\nmy unsaved work\n");
    await writeFile(join(local.root, "new.md"), "# New\n");

    const outcome = await getLatest(await facts(local), ports(local).ports);
    expect(outcome).toMatchObject({ kind: "done", baseUpdate: { kind: "refused" } });
    expect(commitOf(local, "HEAD")).toBe(before);
    expect(await readFile(join(local.root, "a.md"), "utf8")).toBe("# A\n\nmy unsaved work\n");
    expect(existsSync(join(local.root, "new.md"))).toBe(true);
  });

  it("carries uncommitted changes along when they do not touch the new commits", async () => {
    const { local, other } = await setup();
    other.commit("c.md", "# C\n");
    other.git("push", "-q", "origin", "main");
    await writeFile(join(local.root, "a.md"), "# A\n\nmy unsaved work\n");

    const outcome = await getLatest(await facts(local), ports(local).ports);
    expect(outcome).toMatchObject({ baseUpdate: { kind: "updated", commits: 1 } });
    expect(await readFile(join(local.root, "a.md"), "utf8")).toBe("# A\n\nmy unsaved work\n");
  });

  it("leaves a base branch with own or diverged commits as it is", async () => {
    const { local, other } = await setup();
    const own = local.commit("mine.md", "# Mine\n");
    expect(await getLatest(await facts(local), ports(local).ports)).toMatchObject({
      baseUpdate: { kind: "ahead" },
    });
    other.commit("c.md", "# C\n");
    other.git("push", "-q", "origin", "main");
    expect(await getLatest(await facts(local), ports(local).ports)).toMatchObject({
      baseUpdate: { kind: "diverged" },
    });
    expect(commitOf(local, "HEAD")).toBe(own);
  });

  it("on another branch, moves the base branch without checking it out", async () => {
    const { local, other } = await setup();
    local.git("checkout", "-q", "-b", "draft");
    const tip = local.commit("b.md", "# B\n");
    other.commit("c.md", "# C\n");
    other.git("push", "-q", "origin", "main");

    const outcome = await getLatest(await facts(local), ports(local).ports);
    expect(outcome).toEqual({
      kind: "done",
      base: "main",
      baseUpdate: { kind: "updated", commits: 1 },
      merged: false,
    });
    expect(branchOf(local)).toBe("draft");
    expect(commitOf(local, "HEAD")).toBe(tip);
    expect(commitOf(local, "main")).toBe(commitOf(other, "main"));
  });

  it("fast-forwards the current branch to what others pushed to it", async () => {
    const { local, other } = await setup();
    pushedBranch(local, "feature/b");
    other.git("fetch", "-q", "origin");
    other.git("checkout", "-q", "-b", "feature/b", "origin/feature/b");
    const suggestion = other.commit("b.md", "# b.md\n\nA suggestion.\n");
    other.git("push", "-q", "origin", "feature/b");

    const outcome = await getLatest(await facts(local), ports(local).ports);
    expect(outcome).toMatchObject({
      kind: "done",
      branch: { name: "feature/b", update: { kind: "updated", commits: 1 } },
      merged: false,
    });
    expect(commitOf(local, "HEAD")).toBe(suggestion);
  });

  it("recognizes a pushed branch whose changes were squash-merged", async () => {
    const { local, other } = await setup();
    pushedBranch(local, "feature/b");
    squashMerge(other, "feature/b");

    const outcome = await getLatest(await facts(local), ports(local).ports);
    expect(outcome).toMatchObject({ kind: "done", merged: true });
    expect(branchOf(local)).toBe("feature/b");
  });

  it("uses review.base_branch, else the remote's default branch, else asks for the setting", async () => {
    const { local, other } = await setup();
    other.git("checkout", "-q", "-b", "develop");
    other.git("push", "-q", "origin", "develop");
    local.git("fetch", "-q", "origin");
    local.git("checkout", "-q", "-b", "develop", "origin/develop");
    expect(
      await getLatest(await facts(local, { baseBranch: "develop" }), ports(local).ports),
    ).toMatchObject({ base: "develop", baseUpdate: { kind: "up-to-date" } });
    expect(await getLatest(await facts(local), ports(local).ports)).toMatchObject({
      base: "main",
    });

    // Since Git 2.48, fetch recreates refs/remotes/origin/HEAD unless told otherwise.
    local.git("config", "remote.origin.followRemoteHEAD", "never");
    local.git("remote", "set-head", "origin", "--delete");
    expect(await getLatest(await facts(local), ports(local).ports)).toEqual({
      kind: "blocked",
      reason: "unknown-base",
    });
    expect(
      await getLatest(await facts(local, { baseBranch: "release" }), ports(local).ports),
    ).toEqual({ kind: "blocked", reason: "no-base", base: "release" });
  });

  it("explains a detached HEAD, a missing remote, conflicts, and a failed fetch", async () => {
    const { local } = await setup();
    const { ports: value } = ports(local);
    expect(await getLatest(await facts(local, { remotes: [] }), value)).toEqual({
      kind: "blocked",
      reason: "no-remote",
    });
    expect(await getLatest(await facts(local, { conflicted: true }), value)).toEqual({
      kind: "blocked",
      reason: "conflicts",
    });
    const failing = { ...value, fetch: () => Promise.reject(new Error("offline")) };
    expect(await getLatest(await facts(local), failing)).toEqual({
      kind: "fetch-failed",
      failure: "failed",
      detail: "",
    });
    local.git("checkout", "-q", "--detach");
    expect(await getLatest(await facts(local), value)).toEqual({
      kind: "blocked",
      reason: "detached-head",
    });
  });
});

describe("cleanUp", { timeout: GIT_TEST_TIMEOUT_MS }, () => {
  it("after a squash merge, switches to the updated base and deletes the local branch", async () => {
    const { local, other } = await setup();
    pushedBranch(local, "feature/b");
    squashMerge(other, "feature/b");
    await writeFile(join(local.root, "next.md"), "# Next\n");
    const { ports: value, asked } = ports(local);

    const outcome = await cleanUp(await facts(local), value);
    expect(asked).toEqual([{ branch: "feature/b", base: "main", remote: "origin" }]);
    expect(outcome).toEqual({
      kind: "cleaned",
      branch: "feature/b",
      base: "main",
      baseUpdate: { kind: "updated", commits: 1 },
      deleted: true,
    });
    expect(branchOf(local)).toBe("main");
    expect(commitOf(local, "main")).toBe(commitOf(other, "main"));
    expect(hasBranch(local, "feature/b")).toBe(false);
    expect(local.git("config", "--get-regexp", "^branch\\.")).not.toContain("feature/b");
    expect(await readFile(join(local.root, "next.md"), "utf8")).toBe("# Next\n");
    // The remote branch is not touched.
    expect(other.git("ls-remote", "origin", "refs/heads/feature/b")).not.toBe("");
  });

  it("after a merge commit, cleans up the same way", async () => {
    const { local, other } = await setup();
    pushedBranch(local, "feature/b");
    other.git("fetch", "-q", "origin");
    other.git("merge", "-q", "--no-ff", "--no-edit", "origin/feature/b");
    other.git("push", "-q", "origin", "main");

    expect(await cleanUp(await facts(local), ports(local).ports)).toMatchObject({
      kind: "cleaned",
      deleted: true,
    });
    expect(branchOf(local)).toBe("main");
  });

  it("changes nothing while the branch is not merged or has commits after the merge", async () => {
    const { local, other } = await setup();
    const tip = pushedBranch(local, "feature/b");
    const { ports: value, asked } = ports(local);
    expect(await cleanUp(await facts(local), value)).toEqual({
      kind: "not-merged",
      branch: "feature/b",
      base: "main",
    });

    squashMerge(other, "feature/b");
    const later = local.commit("late.md", "# Late\n");
    expect(await cleanUp(await facts(local), value)).toMatchObject({ kind: "not-merged" });
    expect(asked).toEqual([]);
    expect(branchOf(local)).toBe("feature/b");
    expect(commitOf(local, "feature/b")).toBe(later);
    expect(later).not.toBe(tip);
  });

  it("keeps the branch when the base changed the same lines after a squash merge", async () => {
    const { local, other } = await setup();
    pushedBranch(local, "feature/a", "a.md");
    squashMerge(other, "feature/a");
    other.commit("a.md", "# A\n\nrewritten later\n");
    other.git("push", "-q", "origin", "main");

    // Not provable by Git alone; the safe answer is to keep the branch.
    expect(await cleanUp(await facts(local), ports(local).ports)).toMatchObject({
      kind: "not-merged",
    });
    expect(hasBranch(local, "feature/a")).toBe(true);
  });

  it("does nothing when the author declines, or on the base branch", async () => {
    const { local, other } = await setup();
    pushedBranch(local, "feature/b");
    squashMerge(other, "feature/b");
    expect(await cleanUp(await facts(local), ports(local, false).ports)).toEqual({
      kind: "cancelled",
    });
    expect(branchOf(local)).toBe("feature/b");

    local.git("checkout", "-q", "main");
    expect(await cleanUp(await facts(local), ports(local).ports)).toEqual({
      kind: "on-base",
      base: "main",
    });
  });

  it("deletes nothing when switching to the base branch fails", async () => {
    const { local, other } = await setup();
    pushedBranch(local, "feature/b");
    squashMerge(other, "feature/b");
    const { ports: value } = ports(local);
    const failing = {
      ...value,
      checkout: () =>
        Promise.reject(Object.assign(new Error("checkout"), { stderr: "would be overwritten" })),
    };
    expect(await cleanUp(await facts(local), failing)).toEqual({
      kind: "checkout-failed",
      base: "main",
      detail: "would be overwritten",
    });
    expect(hasBranch(local, "feature/b")).toBe(true);
  });

  it("creates the local base branch from the remote when it is missing", async () => {
    const { local, other } = await setup();
    pushedBranch(local, "feature/b");
    local.git("branch", "-q", "-D", "main");
    squashMerge(other, "feature/b");

    expect(await cleanUp(await facts(local), ports(local).ports)).toMatchObject({
      kind: "cleaned",
      baseUpdate: { kind: "up-to-date" },
      deleted: true,
    });
    expect(branchOf(local)).toBe("main");
    expect(local.git("rev-parse", "--abbrev-ref", "main@{u}")).toBe("origin/main");
  });
});

describe("Git building blocks", { timeout: GIT_TEST_TIMEOUT_MS }, () => {
  it("relates commits and proves containment for rebased changes", async () => {
    const { local, other } = await setup();
    const git = new GitBinary("git", local.root);
    const base = commitOf(local, "main");
    const tip = pushedBranch(local, "feature/b");
    expect(await relationOf(git, base, tip)).toBe("behind");
    expect(await relationOf(git, tip, base)).toBe("ahead");
    expect(await relationOf(git, tip, tip)).toBe("same");

    other.git("fetch", "-q", "origin");
    other.git("checkout", "-q", "-b", "rebased", "origin/feature/b");
    other.git("rebase", "-q", "--onto", "main", "main");
    other.commit("c.md", "# C\n");
    other.git("checkout", "-q", "main");
    other.git("merge", "-q", "--ff-only", "rebased");
    other.git("push", "-q", "origin", "main");
    local.git("fetch", "-q", "origin");
    expect(await isContainedIn(git, tip, commitOf(local, "origin/main"))).toBe(true);
    expect(await isContainedIn(git, commitOf(local, "origin/main"), tip)).toBe(false);
  });

  it("accepts ordinary branch and remote names only", () => {
    expect(isSafeRefName("feature/new-page")).toBe(true);
    expect(isSafeRefName("origin", false)).toBe(true);
    for (const name of ["-x", "a..b", "a b", "a:b", "a/", "/a", "a//b", "x.lock", ""]) {
      expect(isSafeRefName(name)).toBe(false);
    }
    expect(isSafeRefName("up/stream", false)).toBe(false);
  });
});
