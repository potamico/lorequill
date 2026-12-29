import * as assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { activateExtension, waitFor, waitForAsync, type InternalApi } from "../support";

function git(cwd: string, ...args: string[]): string {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!name.startsWith("GIT_")) {
      env[name] = value;
    }
  }
  return execFileSync("git", args, {
    cwd,
    env: {
      ...env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "Lorequill Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Lorequill Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
    encoding: "utf8",
  }).trim();
}

suite("Get latest changes and clean up after merge", () => {
  let api: InternalApi;
  let site: string;
  let remote: string;
  let initial: string;

  /** Runs `change` in a fresh clone of the remote: someone else working on the host. */
  async function elsewhere(change: (clone: string) => void | Promise<void>): Promise<void> {
    const clone = await mkdtemp(path.join(tmpdir(), "lq-other-"));
    try {
      git(clone, "clone", "-q", remote, ".");
      await change(clone);
    } finally {
      await rm(clone, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    }
  }

  suiteSetup(async () => {
    api = await activateExtension();
    const folder = vscode.workspace.workspaceFolders?.find(({ name }) => name === "site");
    assert.ok(folder);
    site = realpathSync(folder.uri.fsPath);
    remote = path.join(path.dirname(site), "remote.git");
    initial = git(remote, "rev-parse", "refs/heads/main");
    await waitFor(
      "both folders to load",
      () => api.pagesTree().map((node) => node.children.length),
      (counts) => counts.length === 2 && counts.every((count) => count > 0),
    );
  });

  setup(() => {
    api.useMockHost();
  });

  teardown(() => {
    // Back to the state the other suites expect, on the remote and locally.
    git(remote, "update-ref", "refs/heads/main", initial);
    for (const ref of git(remote, "for-each-ref", "--format=%(refname)", "refs/heads/").split(
      "\n",
    )) {
      if (ref !== "" && ref !== "refs/heads/main") {
        git(remote, "update-ref", "-d", ref);
      }
    }
    git(site, "checkout", "-q", "-f", "-B", "feature/docs", initial);
    git(site, "branch", "-q", "-f", "main", initial);
    git(site, "clean", "-q", "-fd", "--", "docs");
    git(site, "fetch", "-q", "--prune", "origin");
  });

  test("an author gets the latest changes on main through VS Code's fetch", async () => {
    git(site, "checkout", "-q", "main");
    await elsewhere(async (clone) => {
      await writeFile(path.join(clone, "docs", "theirs.md"), "# Theirs\n");
      git(clone, "add", "docs");
      git(clone, "commit", "-q", "-m", "docs: their page");
      git(clone, "push", "-q", "origin", "main");
    });

    const outcome = await api.getLatest({ folder: "site" });
    assert.equal(outcome?.kind, "done");
    assert.deepEqual(outcome.baseUpdate, { kind: "updated", commits: 1 });
    assert.equal(git(site, "rev-parse", "main"), git(remote, "rev-parse", "refs/heads/main"));
    // Git for Windows may check the file out with CRLF (core.autocrlf).
    const theirs = await readFile(path.join(site, "docs", "theirs.md"), "utf8");
    assert.equal(theirs.replace(/\r\n/g, "\n"), "# Theirs\n");
  });

  test("after a squash merge, the branch is recognized and cleaned up with consent", async () => {
    git(site, "checkout", "-q", "-b", "sync/page", initial);
    await writeFile(path.join(site, "docs", "page.md"), "# Page\n");
    git(site, "add", "docs");
    git(site, "commit", "-q", "-m", "docs: a page");
    const submitted = await api.submit({ folder: "site", confirm: true, title: "A page" });
    assert.equal(submitted?.kind, "submitted");

    // The host squash-merges the review into main.
    await elsewhere((clone) => {
      git(clone, "merge", "-q", "--squash", "origin/sync/page");
      git(clone, "commit", "-q", "-m", "A page (#1)");
      git(clone, "push", "-q", "origin", "main");
    });

    const latest = await api.getLatest({ folder: "site" });
    assert.equal(latest?.kind, "done");
    assert.equal(latest.merged, true);
    assert.equal(git(site, "branch", "--show-current"), "sync/page");
    // The status bar keeps offering the clean-up.
    const merged = await waitForAsync(
      "the status bar to show the merged branch",
      async () => (await api.review("site")).status,
      (status) => status.text.includes("Merged"),
    );
    assert.equal(merged.command, "lorequill.cleanUp");

    assert.deepEqual(await api.cleanUp({ folder: "site" }), { kind: "cancelled" });
    assert.equal(git(site, "branch", "--show-current"), "sync/page");

    const cleaned = await api.cleanUp({ folder: "site", confirm: true });
    assert.equal(cleaned?.kind, "cleaned");
    assert.equal(cleaned.deleted, true);
    assert.equal(git(site, "branch", "--show-current"), "main");
    assert.equal(git(site, "rev-parse", "main"), git(remote, "rev-parse", "refs/heads/main"));
    assert.equal(git(site, "branch", "--list", "sync/page"), "");
    assert.ok(git(remote, "rev-parse", "refs/heads/sync/page"), "the remote branch stays");
    // The review link and merged state of the deleted branch are gone once VS Code reports the
    // switch to main.
    await waitForAsync(
      "the status bar to leave the review link",
      async () => (await api.review("site")).status.text,
      (text) => !text.includes("PR #") && !text.includes("Merged"),
    );
  });

  test("keeps a branch whose changes are not merged", async () => {
    git(site, "checkout", "-q", "-b", "sync/open", initial);
    await writeFile(path.join(site, "docs", "open.md"), "# Open\n");
    git(site, "add", "docs");
    git(site, "commit", "-q", "-m", "docs: open page");
    const tip = git(site, "rev-parse", "HEAD");

    const latest = await api.getLatest({ folder: "site" });
    assert.equal(latest?.merged, false);
    assert.doesNotMatch((await api.review("site")).status.text, /Merged/);

    const outcome = await api.cleanUp({ folder: "site", confirm: true });
    assert.equal(outcome?.kind, "not-merged");
    assert.equal(git(site, "branch", "--show-current"), "sync/open");
    assert.equal(git(site, "rev-parse", "sync/open"), tip);
  });
});
