import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { toLintDiagnostics } from "../../src/diagnostics";
import { isLinkTarget, LIMITS, TABLE_COMMANDS } from "../../src/protocol";
import { isTableCommand, TABLE_ACTIONS, TABLE_MENU } from "../../src/table-commands";
import { effectiveViewMode, readViewMode } from "../../src/view-mode";

// The logic of the editor webview that needs no DOM.

describe("view mode", () => {
  it("reads the mode of an earlier session and falls back to Edit", () => {
    expect(readViewMode({ viewMode: "both" })).toBe("both");
    expect(readViewMode({ viewMode: "view", other: 1 })).toBe("view");
    for (const state of [undefined, null, "view", {}, { viewMode: "other" }, { viewMode: 1 }]) {
      expect(readViewMode(state)).toBe("edit");
    }
  });

  it("shows only the editor of Both in a narrow window", () => {
    expect(effectiveViewMode("both", 639)).toBe("edit");
    expect(effectiveViewMode("both", 640)).toBe("both");
    expect(effectiveViewMode("view", 100)).toBe("view");
    expect(effectiveViewMode("edit", 2000)).toBe("edit");
  });
});

describe("table commands", () => {
  function stateAt(marked: string): EditorState {
    const state = EditorState.create({
      doc: marked.replace("^", ""),
      selection: { anchor: marked.indexOf("^") },
      extensions: [markdown({ base: markdownLanguage })],
    });
    ensureSyntaxTree(state, state.doc.length, 5000);
    return state;
  }

  it("offers every table command once in the menu", () => {
    expect(TABLE_MENU.flat().sort()).toEqual([...TABLE_COMMANDS].sort());
  });

  it("tells table commands from other editor commands", () => {
    expect(isTableCommand("tableDelete")).toBe(true);
    expect(isTableCommand("find")).toBe(false);
  });

  it("runs the matching edit, and none outside a table", () => {
    const table = stateAt("| a | b |\n| --- | --- |\n| 1^ | 2 |\n");
    const after = (command: (typeof TABLE_COMMANDS)[number]): string | undefined => {
      const spec = TABLE_ACTIONS[command](table);
      return spec && table.update(spec).state.doc.toString();
    };
    expect(after("tableDeleteRow")).not.toContain("1");
    expect(after("tableDeleteColumn")).not.toContain("a");
    expect(after("tableMoveColumnRight")).toMatch(/^\| b\s*\| a/);
    expect(after("tableMoveColumnLeft")).toBeUndefined();

    const text = stateAt("Te^xt\n");
    for (const command of TABLE_COMMANDS) {
      expect(TABLE_ACTIONS[command](text)).toBeUndefined();
    }
  });
});

describe("diagnostics of the host", () => {
  const doc = Text.of(["First", "Second"]);
  const range = (line: number, from: number, to: number) => ({
    from: { line, character: from },
    to: { line, character: to },
    severity: "warning" as const,
    message: "Problem",
  });

  it("converts positions to offsets and keeps the source", () => {
    expect(toLintDiagnostics(doc, [{ ...range(1, 0, 6), source: "check" }])).toEqual([
      { from: 6, to: 12, severity: "warning", message: "Problem", source: "check" },
    ]);
  });

  it("leaves out ranges outside the document or in the wrong order", () => {
    expect(toLintDiagnostics(doc, [range(5, 0, 1), range(0, 0, 99), range(0, 3, 1)])).toEqual([]);
  });
});

describe("link targets", () => {
  it("accepts one line within the length limit", () => {
    expect(isLinkTarget("page.md#part")).toBe(true);
    expect(isLinkTarget("")).toBe(false);
    expect(isLinkTarget("a\nb")).toBe(false);
    expect(isLinkTarget("a\u007fb")).toBe(false);
    expect(isLinkTarget("a".repeat(LIMITS.maxLinkTarget + 1))).toBe(false);
  });
});
