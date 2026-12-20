import { ADMONITION_MARKER } from "@lorequill/markdown/containers";
import { containerSyntax } from "./container-syntax";

/**
 * Material for MkDocs admonitions (`!!! note "Title"`) and collapsible blocks (`??? tip`,
 * `???+ tip`) for the CodeMirror Markdown parser.
 */
export const admonitionSyntax = containerSyntax("Admonition", ADMONITION_MARKER);

/** The admonition families of Material for MkDocs, with the aliases it accepts. */
const FAMILIES: Readonly<Record<string, string>> = {
  note: "note",
  seealso: "note",
  abstract: "abstract",
  summary: "abstract",
  tldr: "abstract",
  info: "info",
  todo: "info",
  tip: "tip",
  hint: "tip",
  important: "tip",
  success: "success",
  check: "success",
  done: "success",
  question: "question",
  help: "question",
  faq: "question",
  warning: "warning",
  caution: "warning",
  attention: "warning",
  failure: "failure",
  fail: "failure",
  missing: "failure",
  danger: "danger",
  error: "danger",
  bug: "bug",
  example: "example",
  quote: "quote",
  cite: "quote",
};

/** Codicons for the admonition families. */
export const ADMONITION_ICONS: Readonly<Record<string, string>> = {
  note: "edit",
  abstract: "list-unordered",
  info: "info",
  tip: "lightbulb",
  success: "check",
  question: "question",
  warning: "warning",
  failure: "close",
  danger: "zap",
  bug: "bug",
  example: "beaker",
  quote: "quote",
};

/** The admonition family of a type such as `seealso` (case-insensitive); `note` if unknown. */
export function admonitionFamily(type: string): string {
  return FAMILIES[type.toLowerCase()] ?? "note";
}

export interface AdmonitionHeader {
  readonly marker: string;
  /** The admonition family that decides color and icon; `note` for unknown types. */
  readonly family: string;
  /** The quoted title, or the type with an initial capital as Material shows it. */
  readonly title: string;
  readonly collapsible: boolean;
}

/** Reads a marker line such as `??? tip "Title"`; `undefined` if it is not one. */
export function readAdmonitionHeader(text: string): AdmonitionHeader | undefined {
  const match = ADMONITION_MARKER.exec(text.trim());
  if (!match?.[1] || !match[2]) {
    return undefined;
  }
  const type = match[2].split(/[ \t]+/)[0] ?? "note";
  const title = match[3] ?? type.charAt(0).toUpperCase() + type.slice(1);
  return {
    marker: match[1],
    family: admonitionFamily(type),
    title,
    collapsible: match[1].startsWith("???"),
  };
}
