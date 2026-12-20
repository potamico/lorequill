import type { WebviewMessage } from "../protocol";

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

// VS Code hands out its API only once per webview.
const vscode = acquireVsCodeApi();

/** Sends a message to the extension. */
export function post(message: WebviewMessage): void {
  vscode.postMessage(message);
}

/** The state that VS Code keeps for this editor while its tab is hidden or restored. */
export function readState(): unknown {
  return vscode.getState();
}

export function saveState(state: unknown): void {
  vscode.setState(state);
}
