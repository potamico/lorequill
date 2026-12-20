import type { Input, Parser, TreeFragment } from "@lezer/common";
import type { BlockContext, MarkdownConfig } from "@lezer/markdown";
import { findFrontMatter, type FrontMatterBlock } from "@lorequill/markdown/front-matter";

/**
 * YAML front matter for the CodeMirror Markdown parser. It becomes one `FrontMatter` node without
 * Markdown inside, so nothing in the YAML, such as a code fence in a text, affects the page. What
 * front matter is comes from `findFrontMatter`, as for the checks and the preview.
 *
 * `parser` returns the complete parser this extension is part of.
 */
export function frontMatterSyntax(parser: () => Parser): MarkdownConfig {
  return {
    defineNodes: [{ name: "FrontMatter", block: true }],
    parseBlock: [
      {
        name: "FrontMatter",
        before: "HorizontalRule",
        parse(cx, line) {
          if (cx.lineStart !== 0 || cx.depth !== 1 || !line.text.startsWith("---")) {
            return false;
          }
          const block = frontMatterOf(inputOf(cx));
          if (!block) {
            return false;
          }
          while (cx.lineStart < block.contentEnd && cx.nextLine()) {
            // Skip to the closing delimiter line.
          }
          cx.nextLine();
          cx.addElement(cx.elt("FrontMatter", 0, cx.prevLineEnd()));
          return true;
        },
      },
    ],
    // After an edit, the parser reuses the blocks before it. When the edit closes the front matter,
    // those were parsed as Markdown, so the page is parsed anew. Every other edit that changes the
    // front matter touches its node, which is then not reused.
    wrap: (inner, input, fragments, ranges) =>
      reusesMarkdownAtStart(fragments) && frontMatterOf(input)
        ? parser().startParse(input, [], ranges)
        : inner,
  };
}

function frontMatterOf(input: Input): FrontMatterBlock | undefined {
  return input.read(0, Math.min(3, input.length)) === "---"
    ? findFrontMatter(input.read(0, input.length))
    : undefined;
}

/** The text being parsed: a public property of the class that its type declaration leaves out. */
function inputOf(cx: BlockContext): Input {
  return (cx as unknown as { readonly input: Input }).input;
}

function reusesMarkdownAtStart(fragments: readonly TreeFragment[]): boolean {
  const [first] = fragments;
  return first?.from === 0 && first.tree.topNode.firstChild?.name !== "FrontMatter";
}
