import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import type { Translate } from "../core/i18n";

/** The page of the editor webview: only its own script and style, no remote content (§15). */
export function webviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const nonce = randomBytes(16).toString("base64");
  const script = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, "dist", "webview", "main.js"),
  );
  const style = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, "dist", "webview", "main.css"),
  );
  const csp = [
    "default-src 'none'",
    `style-src ${webview.cspSource} 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
    `font-src ${webview.cspSource}`,
    `img-src ${webview.cspSource}`,
    // The preview renders in a worker that the editor script starts from its own bundled code.
    "worker-src blob:",
  ].join("; ");
  return `<!DOCTYPE html>
<html lang="${vscode.env.language}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="lorequill-nonce" content="${nonce}">
<link rel="stylesheet" href="${style.toString()}">
<title>Lorequill</title>
</head>
<body>
<div id="toolbar"></div>
<div id="editor"></div>
<script nonce="${nonce}" src="${script.toString()}"></script>
</body>
</html>`;
}

/** What the editor shows in an untrusted workspace, without scripts. */
export function untrustedHtml(translate: Translate): string {
  const text = translate("editor.untrusted").replace(
    /[&<>"]/g,
    (character) => `&#${String(character.charCodeAt(0))};`,
  );
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head><body><p>${text}</p></body></html>`;
}
