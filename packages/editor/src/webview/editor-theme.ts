import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { codeHighlighter } from "../code-languages";
import type { EditorSettings } from "../protocol";

// Colors come from the VS Code theme, so light, dark, and high-contrast themes work (§8). The
// code here only assigns classes; the look of Markdown elements and the reading layout of
// `Edit` are in `main.css`. The theme below maps CodeMirror's own parts to VS Code colors.

/** Marks link text and URLs, so that Ctrl+hover can underline them (`.cm-lq-follow`). */
const linkClass = HighlightStyle.define([{ tag: [tags.link, tags.url], class: "cm-lq-link" }]);

/** Markdown syntax as `lq-md-*` classes, styled in `main.css`. */
const highlight = HighlightStyle.define([
  { tag: tags.heading, class: "lq-md-heading" },
  { tag: tags.heading1, class: "lq-md-h1" },
  { tag: tags.heading2, class: "lq-md-h2" },
  { tag: tags.heading3, class: "lq-md-h3" },
  { tag: tags.heading4, class: "lq-md-h4" },
  { tag: tags.strong, class: "lq-md-strong" },
  { tag: tags.emphasis, class: "lq-md-emphasis" },
  { tag: tags.strikethrough, class: "lq-md-strikethrough" },
  { tag: [tags.link, tags.url], class: "lq-md-link" },
  { tag: tags.monospace, class: "lq-md-code" },
  { tag: [tags.processingInstruction, tags.meta], class: "lq-md-meta" },
  { tag: tags.quote, class: "lq-md-quote" },
]);

/** Classes for Markdown syntax and links, and colors of code in fenced blocks. */
export const highlighting: Extension = [
  syntaxHighlighting(highlight),
  syntaxHighlighting(linkClass),
  syntaxHighlighting(codeHighlighter()),
];

export const editorTheme = EditorView.theme({
  "&": {
    color: "var(--vscode-editor-foreground)",
    backgroundColor: "var(--vscode-editor-background)",
  },
  ".cm-scroller": {
    fontFamily: "var(--lorequill-font-family)",
    fontSize: "var(--lorequill-font-size)",
    lineHeight: "1.6",
  },
  ".cm-content": { caretColor: "var(--vscode-editorCursor-foreground)", padding: "16px 0" },
  ".cm-line": { padding: "0 24px" },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--vscode-editorCursor-foreground)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--vscode-editor-selectionBackground)",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--vscode-editor-lineHighlightBackground, transparent)",
  },
  ".cm-searchMatch": { backgroundColor: "var(--vscode-editor-findMatchHighlightBackground)" },
  ".cm-searchMatch-selected": { backgroundColor: "var(--vscode-editor-findMatchBackground)" },
  ".cm-panels": {
    backgroundColor: "var(--vscode-editorWidget-background)",
    color: "var(--vscode-editorWidget-foreground)",
  },
  ".cm-panels input, .cm-panels button": {
    color: "var(--vscode-input-foreground)",
    backgroundColor: "var(--vscode-input-background)",
    border: "1px solid var(--vscode-input-border, transparent)",
    fontFamily: "var(--vscode-font-family)",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--vscode-editorHoverWidget-background)",
    color: "var(--vscode-editorHoverWidget-foreground)",
    border: "1px solid var(--vscode-editorHoverWidget-border)",
  },
  ".cm-lq-bullet": { color: "var(--vscode-descriptionForeground)" },
});

/** The VS Code editor settings that the editor follows; fonts and widths are CSS variables. */
export function settingsExtension(settings: EditorSettings): Extension {
  document.documentElement.style.setProperty("--lorequill-font-family", settings.fontFamily);
  document.documentElement.style.setProperty(
    "--lorequill-font-size",
    `${String(settings.fontSize)}px`,
  );
  document.documentElement.style.setProperty(
    "--lorequill-max-width",
    settings.maxTextWidth > 0 ? `${String(settings.maxTextWidth)}px` : "none",
  );
  return [
    EditorState.tabSize.of(settings.tabSize),
    indentUnit.of(" ".repeat(settings.tabSize)),
    settings.wordWrap ? EditorView.lineWrapping : [],
  ];
}
