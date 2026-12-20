import { IterMode } from "@lezer/common";
import { findFrontMatter } from "@lorequill/markdown/front-matter";
import { parseMarkdown } from "@lorequill/markdown/parse";
import type { Nodes } from "mdast";
import { editorMarkdown } from "../../src/editor-markdown";

/** A construct the editor's display depends on, at its source range. */
interface Construct {
  readonly kind: string;
  readonly from: number;
  readonly to: number;
}

const EDITOR_KINDS: Readonly<Record<string, string>> = {
  Emphasis: "emphasis",
  StrongEmphasis: "strong",
  Strikethrough: "strikethrough",
  InlineCode: "code",
  Link: "link",
  Autolink: "link",
  Image: "image",
  FencedCode: "fenced code",
  Table: "table",
  Admonition: "admonition",
};

const PREVIEW_KINDS: Readonly<Record<string, string>> = {
  emphasis: "emphasis",
  strong: "strong",
  delete: "strikethrough",
  inlineCode: "code",
  link: "link",
  linkReference: "link",
  image: "image",
  imageReference: "image",
  table: "table",
};

const parser = editorMarkdown().language.parser;

/** The constructs as the editor sees them (Lezer). */
function editorConstructs(text: string): Construct[] {
  const found: Construct[] = [];
  parser.parse(text).iterate({
    // Code inside fences and HTML has its own parsers, which are not compared.
    mode: IterMode.IgnoreMounts,
    enter(node) {
      const { name, from, to } = node;
      const level = /^(?:ATX|Setext)Heading([1-6])$/.exec(name)?.[1];
      const kind = level ? `heading ${level}` : EDITOR_KINDS[name];
      if (kind) {
        found.push({ kind, from, to });
      } else if (name === "URL" && !/^(?:Link|Image|Autolink)/.test(node.node.parent?.name ?? "")) {
        // A bare address (GFM autolink literal).
        found.push({ kind: "link", from, to });
      } else if (name === "TaskMarker") {
        const item = node.node.parent?.parent;
        const checked = text.slice(from, to) === "[ ]" ? "open" : "done";
        found.push({ kind: `task ${checked}`, from: item?.from ?? from, to: item?.to ?? to });
      }
    },
  });
  return found;
}

/** The constructs as the checks and the preview see them (micromark). */
function previewConstructs(text: string): Construct[] {
  const found: Construct[] = [];
  const visit = (node: Nodes): void => {
    const from = node.position?.start.offset ?? 0;
    const to = node.position?.end.offset ?? 0;
    const simple = PREVIEW_KINDS[node.type];
    if (simple) {
      found.push({ kind: simple, from, to });
    } else if (node.type === "heading") {
      found.push({ kind: `heading ${String(node.depth)}`, from, to });
    } else if (node.type === "code" && /^(?:```|~~~)/.test(text.slice(from, to))) {
      found.push({ kind: "fenced code", from, to });
    } else if (node.type === "listItem" && typeof node.checked === "boolean") {
      found.push({ kind: `task ${node.checked ? "done" : "open"}`, from, to });
    } else if (node.type === "container" && node.kind !== "tab") {
      found.push({ kind: "admonition", from, to });
    }
    if ("children" in node) {
      node.children.forEach(visit);
    }
  };
  visit(parseMarkdown(text).root);
  return found;
}

/**
 * The constructs on which the two parsers disagree, as `editor: <kind> <source>` or
 * `preview: <kind> <source>` for the side that sees them, with the first line of the source. Only kind and source range count, not
 * the shape of the trees. Surrounding white space is not part of a range, because the parsers
 * attribute blank lines and indentation differently. The front matter is left out: the editor
 * hides it, and the preview does not parse it. Line endings are LF, as in the editor's document.
 */
export function parserDifferences(original: string): string[] {
  const text = original.replaceAll("\r\n", "\n");
  const bodyStart = findFrontMatter(text)?.end ?? 0;
  const describe = (constructs: readonly Construct[]): Map<string, string> => {
    const result = new Map<string, string>();
    for (const { kind, from, to } of constructs) {
      if (to <= bodyStart) {
        continue;
      }
      const source = text.slice(from, to);
      const start = from + source.length - source.trimStart().length;
      const end = from + source.trimEnd().length;
      const [first = "", ...more] = source.trim().split("\n");
      const label = `${kind} ${first}${more.length > 0 ? " …" : ""}`;
      result.set(`${kind}|${String(start)}|${String(end)}`, label);
    }
    return result;
  };
  const editor = describe(editorConstructs(text));
  const preview = describe(previewConstructs(text));
  return [
    ...[...editor].filter(([key]) => !preview.has(key)).map(([, label]) => `editor: ${label}`),
    ...[...preview].filter(([key]) => !editor.has(key)).map(([, label]) => `preview: ${label}`),
  ];
}
