import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/*
 * Sets the version of a release (docs/release.md, step 2): every package and its internal
 * dependencies, package-lock.json, the engine version in the examples of the documentation, and
 * a section of CHANGELOG.md with the entries under [Unreleased]. It changes files only; review the
 * diff, then run `npm run verify`, which rebuilds action/dist.
 *
 *   npm run set-version -- <version> [--date YYYY-MM-DD]
 */

const VERSION = /^\d+\.\d+\.\d+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const INTERNAL = "@lorequill/";
const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "peerDependencies"];

/** Documents whose examples name the engine version, as `engine_version: <version>`. */
export const ENGINE_VERSION_DOCUMENTS = ["docs/user-guide.md", "docs/reference/ci.md"];

/** The manifest with the new version, also for its dependencies on other Lorequill packages. */
export function setManifestVersion(manifest, version) {
  const result = { ...manifest, version };
  for (const field of DEPENDENCY_FIELDS) {
    const dependencies = manifest[field];
    if (dependencies) {
      result[field] = Object.fromEntries(
        Object.entries(dependencies).map(([name, range]) => [
          name,
          name.startsWith(INTERNAL) ? version : range,
        ]),
      );
    }
  }
  return result;
}

/** Replaces the version in every `engine_version: <version>` of a document. */
export function setEngineVersion(text, version) {
  return text.replace(/(engine_version: )\d+\.\d+\.\d+/g, `$1${version}`);
}

/**
 * Moves the entries under [Unreleased] into a section for the version and adds its compare link.
 * Fails when there are no entries or the version already has a section.
 */
export function releaseChangelog(text, version, date) {
  const unreleased = "## [Unreleased]\n";
  const start = text.indexOf(unreleased);
  if (start < 0) {
    throw new Error("CHANGELOG.md has no [Unreleased] section.");
  }
  if (text.includes(`## [${version}]`)) {
    throw new Error(`CHANGELOG.md already has a section for ${version}.`);
  }
  const bodyStart = start + unreleased.length;
  const next = text.indexOf("\n## [", bodyStart);
  const body = text.slice(bodyStart, next < 0 ? text.length : next);
  if (!/^- /m.test(body)) {
    throw new Error("CHANGELOG.md has no entries under [Unreleased].");
  }
  const link = /^\[Unreleased\]: (\S+)\/compare\/v(\S+)\.\.\.HEAD$/m.exec(text);
  if (!link) {
    throw new Error("CHANGELOG.md has no compare link for [Unreleased].");
  }
  const [line, repository, previous] = link;
  return (
    text.slice(0, bodyStart) +
    `\n## [${version}] - ${date}\n` +
    text
      .slice(bodyStart)
      .replace(
        line,
        `[Unreleased]: ${repository}/compare/v${version}...HEAD\n` +
          `[${version}]: ${repository}/compare/v${previous}...v${version}`,
      )
  );
}

function main(argv) {
  const [version, ...options] = argv;
  const dateIndex = options.indexOf("--date");
  const date = dateIndex < 0 ? new Date().toISOString().slice(0, 10) : options[dateIndex + 1];
  if (!version || !VERSION.test(version) || !date || !DATE.test(date)) {
    console.error("Usage: node scripts/set-version.mjs <MAJOR.MINOR.PATCH> [--date YYYY-MM-DD]");
    process.exit(2);
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const read = (path) => readFileSync(join(root, path), "utf8");
  const write = (path, text) => writeFileSync(join(root, path), text);

  const current = JSON.parse(read("package.json")).version;
  if (current === version) {
    console.error(`The version is already ${version}.`);
    process.exit(2);
  }
  // Everything is computed first, so an error changes no file.
  const manifests = [
    "package.json",
    ...readdirSync(join(root, "packages")).map((name) => `packages/${name}/package.json`),
  ];
  const changes = new Map(
    manifests.map((path) => [
      path,
      `${JSON.stringify(setManifestVersion(JSON.parse(read(path)), version), null, 2)}\n`,
    ]),
  );
  for (const path of ENGINE_VERSION_DOCUMENTS) {
    changes.set(path, setEngineVersion(read(path), version));
  }
  changes.set("CHANGELOG.md", releaseChangelog(read("CHANGELOG.md"), version, date));
  for (const [path, text] of changes) {
    write(path, text);
  }
  // The lockfile records the version of every workspace; nothing is downloaded or run.
  execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  console.log(
    `Version ${current} -> ${version}, CHANGELOG.md dated ${date}. ` +
      "Review the diff and run `npm run verify` (it rebuilds action/dist).",
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
