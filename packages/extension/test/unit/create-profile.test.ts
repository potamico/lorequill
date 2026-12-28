import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProfile } from "@lorequill/profile";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  contentRootProblem,
  newProfileText,
  normalizeContentRoot,
  profileExists,
  proposeContentRoot,
  writeNewProfile,
} from "../../src/core/create-profile";

let base: string;
let folder: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "lorequill-create-profile-"));
  folder = join(base, "folder");
  await mkdir(folder);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

/** Directory links work without privileges on Windows only as junctions. */
async function linkDirectory(target: string, path: string): Promise<void> {
  await symlink(target, path, process.platform === "win32" ? "junction" : "dir");
}

describe("content root of a new profile", () => {
  it.each([
    ["docs", "docs"],
    [" ./docs/ ", "docs"],
    ["docs\\guide", "docs/guide"],
    ["docs//guide/.", "docs/guide"],
    ["", "."],
    [".", "."],
    ["./", "."],
    ["/etc/", "/etc"],
    ["../other", "../other"],
  ])("normalizes %j to %j", (input, expected) => {
    expect(normalizeContentRoot(input)).toBe(expected);
  });

  it("proposes docs only if it is a directory", async () => {
    expect(await proposeContentRoot(folder)).toBe(".");
    await writeFile(join(folder, "docs"), "a file");
    expect(await proposeContentRoot(folder)).toBe(".");
    await rm(join(folder, "docs"));
    await mkdir(join(folder, "docs"));
    expect(await proposeContentRoot(folder)).toBe("docs");
  });

  it("reports roots that the profile would not accept or find", async () => {
    await mkdir(join(folder, "docs", "guide"), { recursive: true });
    await writeFile(join(folder, "file"), "");
    await mkdir(join(base, "elsewhere"));
    await linkDirectory(join(base, "elsewhere"), join(folder, "link"));

    expect(await contentRootProblem(folder, ".")).toBeUndefined();
    expect(await contentRootProblem(folder, "docs/guide")).toBeUndefined();
    expect(await contentRootProblem(folder, "nowhere")).toBe("missing");
    expect(await contentRootProblem(folder, "file")).toBe("missing");
    expect(await contentRootProblem(folder, "link")).toBe("outside");
    expect(await contentRootProblem(folder, "../elsewhere")).toBe("invalid");
    expect(await contentRootProblem(folder, "/etc")).toBe("invalid");
    expect(await contentRootProblem(folder, "C:/docs")).toBe("invalid");
  });
});

describe("a new profile", () => {
  it("is a valid minimal profile", async () => {
    const text = newProfileText("docs") ?? "";
    expect(text).toContain("\n  root: docs\n");
    expect(await writeNewProfile(folder, text)).toBe("created");
    expect(await loadProfile(folder)).toEqual({
      ok: true,
      profile: {
        version: 1,
        content: { root: "docs", include: ["**/*.md"] },
        checks: {
          rules: [
            { id: "links", rule: "relative-links" },
            { id: "images", rule: "image-alt-text" },
          ],
        },
      },
    });
  });

  it.each(["true", "2026", "a #b", "- x", "Doku & Texte", "日本語", "it's", "{a}"])(
    "keeps the directory name %j as text",
    async (root) => {
      await writeNewProfile(folder, newProfileText(root) ?? "");
      const result = await loadProfile(folder);
      expect(result.ok && result.profile.content.root).toBe(root);
    },
  );

  it("never overwrites an existing profile", async () => {
    const file = join(folder, ".lorequill", "config.yaml");
    expect(await profileExists(folder)).toBe(false);
    await mkdir(join(folder, ".lorequill"));
    expect(await profileExists(folder)).toBe(false);
    await writeFile(file, "mine");
    expect(await profileExists(folder)).toBe(true);
    expect(await writeNewProfile(folder, "new")).toBe("exists");
    expect(await readFile(file, "utf8")).toBe("mine");
  });

  it("is not written through a .lorequill link that leaves the folder", async () => {
    const elsewhere = join(base, "elsewhere");
    await mkdir(elsewhere);
    await linkDirectory(elsewhere, join(folder, ".lorequill"));
    expect(await writeNewProfile(folder, "new")).toBe("outside");
    await expect(readFile(join(elsewhere, "config.yaml"))).rejects.toThrow();
  });

  it("reports when .lorequill is a file", async () => {
    await writeFile(join(folder, ".lorequill"), "");
    expect(await profileExists(folder)).toBe(false);
    expect(await writeNewProfile(folder, "new")).toBe("failed");
  });
});
