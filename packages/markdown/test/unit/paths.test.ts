import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import { describe, expect, it } from "vitest";
import { realPathInside, relativeInside } from "../../src/paths";

describe("relativeInside", () => {
  it("gives the POSIX path inside the root, and an empty path for the root", () => {
    expect(relativeInside("/repo/docs", "/repo/docs/a/b.md", posix)).toBe("a/b.md");
    expect(relativeInside("/repo/docs/", "/repo/docs", posix)).toBe("");
  });

  it("rejects paths outside the root, including a sibling with the same prefix", () => {
    expect(relativeInside("/repo/docs", "/repo/README.md", posix)).toBeUndefined();
    expect(relativeInside("/repo/docs", "/repo/docs-old/a.md", posix)).toBeUndefined();
    expect(relativeInside("/repo/docs", "/repo/docs/../x.md", posix)).toBeUndefined();
  });

  it("keeps names that start with two dots", () => {
    expect(relativeInside("/repo/docs", "/repo/docs/..notes.md", posix)).toBe("..notes.md");
  });

  it("follows Windows rules: drive letter and name case do not matter", () => {
    expect(relativeInside("D:\\a\\site\\docs", "d:\\a\\site\\docs\\iam\\x.md", win32)).toBe(
      "iam/x.md",
    );
    expect(relativeInside("c:\\Repo\\Docs", "C:\\repo\\docs\\a.md", win32)).toBe("a.md");
    expect(relativeInside("C:\\repo\\docs", "D:\\repo\\docs\\a.md", win32)).toBeUndefined();
    expect(relativeInside("C:\\repo\\docs", "C:\\repo\\a.md", win32)).toBeUndefined();
  });
});

describe("realPathInside", () => {
  it("follows symbolic links, so a link cannot lead outside", async () => {
    const base = await mkdtemp(join(tmpdir(), "lorequill-paths-"));
    try {
      await mkdir(join(base, "root"));
      await writeFile(join(base, "root", "page.md"), "");
      await writeFile(join(base, "outside.md"), "");
      expect(await realPathInside(join(base, "root"), join(base, "root", "page.md"))).toBe(
        "page.md",
      );
      try {
        await symlink(join(base, "outside.md"), join(base, "root", "link.md"));
      } catch {
        return; // Creating symbolic links needs a privilege on Windows.
      }
      expect(
        await realPathInside(join(base, "root"), join(base, "root", "link.md")),
      ).toBeUndefined();
      expect(
        await realPathInside(join(base, "root"), join(base, "root", "missing.md")),
      ).toBeUndefined();
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});
