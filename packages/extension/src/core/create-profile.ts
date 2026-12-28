import { lstat, mkdir, realpath, stat, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { parseProfile, PROFILE_RELATIVE_PATH } from "@lorequill/profile";
import { relativeInside } from "@lorequill/markdown";

/** Why a directory cannot be the content root of a new profile. */
export type NewContentRootProblem = "invalid" | "missing" | "outside";

/** `created`, or why no profile was written; an existing one is never changed. */
export type WriteProfileResult = "created" | "exists" | "outside" | "failed";

const PROFILE_REFERENCE_URL = "https://lorequill.potamico.org/reference/profile/";

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

function profilePath(folder: string): string {
  return path.join(folder, ...PROFILE_RELATIVE_PATH.split("/"));
}

/** Accepts `./docs/`, `docs\guide`, and an empty text for the folder itself. */
export function normalizeContentRoot(input: string): string {
  const segments = input.trim().replaceAll("\\", "/").split("/");
  // A leading slash stays, so that an absolute path is rejected instead of reinterpreted.
  const [first, ...rest] = segments;
  const kept = rest.filter((segment) => segment !== "" && segment !== ".");
  if (first === "" && kept.length > 0) {
    return `/${kept.join("/")}`;
  }
  return [...(first === "" || first === "." ? [] : [first]), ...kept].join("/") || ".";
}

/**
 * The minimal profile for a content root, or `undefined` when the profile schema does not allow
 * the root. The root is quoted only when YAML would read the plain text as something else.
 */
export function newProfileText(root: string): string | undefined {
  for (const scalar of [root, JSON.stringify(root)]) {
    const text = `# Lorequill profile. All options: ${PROFILE_REFERENCE_URL}
version: 1

content:
  root: ${scalar}
  include: ["**/*.md"]

checks:
  rules:
    - { id: links, rule: relative-links }
    - { id: images, rule: image-alt-text }
`;
    const result = parseProfile(text);
    if (result.ok && result.profile.content.root === root) {
      return text;
    }
  }
  return undefined;
}

/** The proposed content root: `docs` if the folder has that directory, otherwise the folder. */
export async function proposeContentRoot(folder: string): Promise<string> {
  return (await contentRootProblem(folder, "docs")) === undefined ? "docs" : ".";
}

/** Checks a normalized content root like the page scan does after the profile is loaded. */
export async function contentRootProblem(
  folder: string,
  root: string,
): Promise<NewContentRootProblem | undefined> {
  if (newProfileText(root) === undefined) {
    return "invalid";
  }
  try {
    const target = await realpath(path.join(folder, ...root.split("/")));
    if (relativeInside(await realpath(folder), target) === undefined) {
      return "outside";
    }
    return (await stat(target)).isDirectory() ? undefined : "missing";
  } catch {
    return "missing";
  }
}

/** Whether anything is at the profile path, also a broken symbolic link. */
export async function profileExists(folder: string): Promise<boolean> {
  try {
    await lstat(profilePath(folder));
    return true;
  } catch (error) {
    return !(isNodeError(error) && (error.code === "ENOENT" || error.code === "ENOTDIR"));
  }
}

/**
 * Writes a new profile. The file is created exclusively, so a profile that appears in the meantime
 * is kept, and a `.lorequill` link that leads out of the folder is not followed.
 */
export async function writeNewProfile(folder: string, text: string): Promise<WriteProfileResult> {
  const file = profilePath(folder);
  const directory = path.dirname(file);
  try {
    await mkdir(directory, { recursive: true });
    if (relativeInside(await realpath(folder), await realpath(directory)) === undefined) {
      return "outside";
    }
    await writeFile(file, text, { encoding: "utf8", flag: "wx" });
    return "created";
  } catch (error) {
    // `mkdir` also reports EEXIST when `.lorequill` is a file; then there is no profile.
    const exists = isNodeError(error) && error.code === "EEXIST" && error.syscall === "open";
    return exists ? "exists" : "failed";
  }
}
