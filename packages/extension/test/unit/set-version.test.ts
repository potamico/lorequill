import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ENGINE_VERSION_DOCUMENTS,
  releaseChangelog,
  setEngineVersion,
  setManifestVersion,
} from "../../../../scripts/set-version.mjs";

// scripts/set-version.mjs, which sets the version of a release (docs/release.md, step 2).

const root = resolve(import.meta.dirname, "../../../..");

describe("setManifestVersion", () => {
  it("sets the version and the internal dependencies, and keeps the others", () => {
    const manifest = {
      name: "@lorequill/server",
      version: "0.5.0",
      dependencies: { "@lorequill/checks": "0.5.0", yaml: "2.8.1" },
      devDependencies: { "@lorequill/profile": "0.5.0", vitest: "5.1.2" },
    };
    expect(setManifestVersion(manifest, "0.6.0")).toEqual({
      name: "@lorequill/server",
      version: "0.6.0",
      dependencies: { "@lorequill/checks": "0.6.0", yaml: "2.8.1" },
      devDependencies: { "@lorequill/profile": "0.6.0", vitest: "5.1.2" },
    });
  });
});

describe("setEngineVersion", () => {
  it("replaces every engine version of a document", () => {
    expect(setEngineVersion("checks:\n  engine_version: 0.5.0 # pinned\n", "0.6.0")).toBe(
      "checks:\n  engine_version: 0.6.0 # pinned\n",
    );
  });

  it("finds an engine version in every listed document", () => {
    for (const path of ENGINE_VERSION_DOCUMENTS) {
      expect(readFileSync(resolve(root, path), "utf8")).toMatch(/engine_version: \d+\.\d+\.\d+/);
    }
  });
});

describe("releaseChangelog", () => {
  const changelog = [
    "# Changelog",
    "",
    "## [Unreleased]",
    "",
    "### Added",
    "",
    "- Something new.",
    "",
    "## [0.5.0] - 2026-12-20",
    "",
    "- Older.",
    "",
    "[Unreleased]: https://github.com/potamico/lorequill/compare/v0.5.0...HEAD",
    "[0.5.0]: https://github.com/potamico/lorequill/compare/v0.4.0...v0.5.0",
    "",
  ].join("\n");

  it("moves the entries under [Unreleased] into a dated section with a compare link", () => {
    expect(releaseChangelog(changelog, "0.6.0", "2027-01-15")).toBe(
      [
        "# Changelog",
        "",
        "## [Unreleased]",
        "",
        "## [0.6.0] - 2027-01-15",
        "",
        "### Added",
        "",
        "- Something new.",
        "",
        "## [0.5.0] - 2026-12-20",
        "",
        "- Older.",
        "",
        "[Unreleased]: https://github.com/potamico/lorequill/compare/v0.6.0...HEAD",
        "[0.6.0]: https://github.com/potamico/lorequill/compare/v0.5.0...v0.6.0",
        "[0.5.0]: https://github.com/potamico/lorequill/compare/v0.4.0...v0.5.0",
        "",
      ].join("\n"),
    );
  });

  it("refuses a version without entries or with a section", () => {
    const released = releaseChangelog(changelog, "0.6.0", "2027-01-15");
    expect(() => releaseChangelog(released, "0.6.1", "2027-01-16")).toThrow(/no entries/);
    expect(() => releaseChangelog(changelog, "0.5.0", "2027-01-16")).toThrow(/already/);
  });

  it("accepts the changelog of the repository", () => {
    const text = readFileSync(resolve(root, "CHANGELOG.md"), "utf8");
    const hasEntries = /## \[Unreleased\]\n+(?:###[^\n]*\n+)?- /.test(text);
    if (hasEntries) {
      expect(releaseChangelog(text, "99.0.0", "2099-01-01")).toContain("## [99.0.0] - 2099-01-01");
    } else {
      expect(() => releaseChangelog(text, "99.0.0", "2099-01-01")).toThrow(/no entries/);
    }
  });
});
