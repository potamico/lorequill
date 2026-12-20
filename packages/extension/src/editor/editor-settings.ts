import { EDITOR_LABEL_KEYS, type EditorLabels, type EditorSettings } from "@lorequill/editor";
import * as vscode from "vscode";
import type { MessageKey, Translate } from "../core/i18n";

/** The VS Code settings that the editor follows. */
export function readSettings(document: vscode.TextDocument): EditorSettings {
  const editor = vscode.workspace.getConfiguration("editor", {
    uri: document.uri,
    languageId: document.languageId,
  });
  const fontSize = editor.get<number>("fontSize", 14);
  const tabSize = editor.get<number | string>("tabSize", 4);
  return {
    fontFamily: editor.get<string>("fontFamily", "monospace").slice(0, 1000),
    fontSize: fontSize > 0 && fontSize <= 200 ? fontSize : 14,
    tabSize: typeof tabSize === "number" && tabSize >= 1 && tabSize <= 16 ? Math.round(tabSize) : 4,
    wordWrap: editor.get<string>("wordWrap", "off") !== "off",
    maxTextWidth: readMaxTextWidth(document),
  };
}

/** `lorequill.editor.maxTextWidth`: the text column width in `Edit` (§8). */
function readMaxTextWidth(document: vscode.TextDocument): number {
  const width = vscode.workspace
    .getConfiguration("lorequill.editor", document.uri)
    .get<number>("maxTextWidth", 800);
  return typeof width === "number" && Number.isFinite(width)
    ? Math.min(Math.max(Math.round(width), 0), 10_000)
    : 800;
}

/** Toolbar and widget texts in the display language (catalog keys `editor.label.*`). */
export function readLabels(translate: Translate): EditorLabels {
  return Object.fromEntries(
    EDITOR_LABEL_KEYS.map((key) => [key, translate(`editor.label.${key}` as MessageKey)]),
  ) as EditorLabels;
}
