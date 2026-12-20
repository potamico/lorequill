import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { editorMarkdown } from "../../src/editor-markdown";

function create(doc: string): EditorState {
  return EditorState.create({ doc, extensions: editorMarkdown() });
}

/** Top-level blocks with their ranges. */
function blocks(state: EditorState): string[] {
  const result: string[] = [];
  const tree = ensureSyntaxTree(state, state.doc.length, 10_000);
  for (let node = tree?.topNode.firstChild; node; node = node.nextSibling) {
    result.push(`${node.name} ${String(node.from)}-${String(node.to)}`);
  }
  return result;
}

/** The parser only reuses blocks more than 128 characters away from an edit. */
const LONG = "key: *value*\n\n".repeat(40);

describe("front matter syntax", () => {
  it("is one node without Markdown inside", () => {
    expect(blocks(create("---\na: |\n  ```\n---\n# T\n"))).toEqual([
      "FrontMatter 0-18",
      "ATXHeading1 19-22",
    ]);
    expect(blocks(create("---\n---"))).toEqual(["FrontMatter 0-7"]);
  });

  it("exists only at the start and only when closed", () => {
    expect(blocks(create("---\n\ntext\n"))).toEqual(["HorizontalRule 0-3", "Paragraph 5-9"]);
    expect(blocks(create("\n---\na: b\n---\n"))[0]).toBe("HorizontalRule 1-4");
    expect(blocks(create("> ---\n> a\n> ---\n"))).toEqual(["Blockquote 0-15"]);
  });

  // The editor parses incrementally; every step must give the same tree as parsing from scratch.
  it.each([
    [`---\na: b\n\n${LONG}# T\n\n${LONG}`],
    [`---\na: |\n  \`\`\`\n  x\n\n${LONG}# T\n\n\`\`\`\ncode\n\`\`\`\n\n${LONG}`],
  ])("follows edits that open, close, move, and remove it (%#)", (text) => {
    let state = create(text);
    blocks(state);
    const edit = (from: number, to: number, insert: string): void => {
      state = state.update({ changes: { from, to, insert } }).state;
      expect(blocks(state), `after ${JSON.stringify({ from, to, insert })}`).toEqual(
        blocks(create(state.doc.toString())),
      );
    };
    const heading = text.indexOf("# T");
    for (const [index, character] of ["-", "-", "-", "\n"].entries()) {
      edit(heading + index, heading + index, character);
    }
    expect(blocks(state)[0]).toMatch(/^FrontMatter/);
    edit(state.doc.length, state.doc.length, "\nmore");
    edit(9, 9, "---\n");
    edit(9, 13, "");
    edit(heading, heading + 1, "");
    edit(heading, heading, "-");
    edit(0, 1, "");
    edit(0, 0, "-");
    edit(heading, heading + 4, "");
    expect(blocks(state)[0]).not.toMatch(/^FrontMatter/);
  });
});
