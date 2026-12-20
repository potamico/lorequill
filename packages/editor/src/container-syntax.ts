import { tags } from "@lezer/highlight";
import type { Line, MarkdownConfig } from "@lezer/markdown";

const BODY_INDENT = 4;

/**
 * A Material for MkDocs container for the CodeMirror Markdown parser: the node `name` with a
 * `<name>Mark` for its marker line. Like a blockquote, the block is a composite: its body is the
 * following lines that are blank or indented by four more columns than the marker, and the body is
 * parsed as ordinary Markdown, so lists, emphasis, and code inside are recognized. The marker
 * syntax is the one `packages/markdown` uses for checks and the preview.
 *
 * One difference to Python-Markdown is accepted because this parser only drives the editor's
 * display: an unindented line directly after a body paragraph continues that paragraph (CommonMark
 * lazy continuation, as for blockquotes) instead of ending the block.
 */
export function containerSyntax(name: string, marker: RegExp): MarkdownConfig {
  const isMarker = (line: Line): boolean =>
    line.indent - line.baseIndent < 4 && marker.test(line.text.slice(line.pos));
  return {
    defineNodes: [
      {
        name,
        block: true,
        composite(_cx, line, value) {
          if (line.next < 0) {
            return true;
          }
          if (line.indent < line.baseIndent + value) {
            return false;
          }
          line.moveBaseColumn(line.baseIndent + value);
          return true;
        },
      },
      { name: `${name}Mark`, style: tags.processingInstruction },
    ],
    parseBlock: [
      {
        name,
        parse(cx, line) {
          if (!isMarker(line)) {
            return false;
          }
          cx.startComposite(name, line.pos, line.indent - line.baseIndent + BODY_INDENT);
          cx.addElement(
            cx.elt(`${name}Mark`, cx.lineStart + line.pos, cx.lineStart + line.text.length),
          );
          line.moveBase(line.text.length);
          return null;
        },
        // A marker line ends a paragraph, like a heading does.
        endLeaf: (_cx, line) => isMarker(line),
      },
    ],
  };
}
