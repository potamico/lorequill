import {
  parseWebviewMessage,
  type EditorDiagnostic,
  type EditorLabels,
  type HostAction,
  type HostMessage,
  type PageLocation,
  type TextChange,
  type WebviewMessage,
  type ImageFile,
} from "@lorequill/editor";
import * as vscode from "vscode";
import { readSettings } from "./editor-settings";

/** One open Lorequill editor, exposed to the extension's integration tests. */
export interface EditorSessionProbe {
  readonly uri: vscode.Uri;
  /** Messages sent to the webview, oldest first. */
  readonly sent: readonly HostMessage[];
  /** Feeds a message as if the webview had sent it; resolves when it was processed. */
  receive(message: unknown): Promise<void>;
}

/** How long a save or undo waits for the webview to send collected typing. */
const FLUSH_TIMEOUT_MS = 1000;

/** What the session needs from its provider. */
export interface SessionHost {
  /** Toolbar and widget texts in the display language. */
  readonly labels: EditorLabels;
  act(session: EditorSession, action: HostAction): Promise<void>;
  selectionChanged(session: EditorSession): void;
  openLink(session: EditorSession, target: string): Promise<void>;
  /** Insert Link: lets the author choose a link and sends it to the webview. */
  insertLink(session: EditorSession, selection: string): Promise<void>;
  /** Link completion inside a destination. */
  complete(session: EditorSession, id: number, anchorsOf: string | undefined): Promise<void>;
  /** Pasted or dropped images: stores them and sends their links to the webview. */
  insertImages(
    session: EditorSession,
    files: readonly ImageFile[],
    tooLarge: number,
  ): Promise<void>;
  /** Images dropped from VS Code's Explorer: links or copies them. */
  dropUris(session: EditorSession, uris: readonly string[]): Promise<void>;
  /** The page's place in its content root, for images in the rendered preview. */
  pageLocation(session: EditorSession, webview: vscode.Webview): PageLocation | undefined;
  /** Whether the page belongs to a folder with a ready profile (managed editing). */
  isManaged(uri: vscode.Uri): boolean;
}

function toRange(change: TextChange): vscode.Range {
  return new vscode.Range(
    change.from.line,
    change.from.character,
    change.to.line,
    change.to.character,
  );
}

function toDiagnostics(uri: vscode.Uri): EditorDiagnostic[] {
  return vscode.languages.getDiagnostics(uri).map((diagnostic) => ({
    from: { line: diagnostic.range.start.line, character: diagnostic.range.start.character },
    to: { line: diagnostic.range.end.line, character: diagnostic.range.end.character },
    severity:
      diagnostic.severity === vscode.DiagnosticSeverity.Error
        ? "error"
        : diagnostic.severity === vscode.DiagnosticSeverity.Warning
          ? "warning"
          : "info",
    message: diagnostic.message.slice(0, 10_000),
    ...(diagnostic.source === undefined ? {} : { source: diagnostic.source.slice(0, 200) }),
  }));
}

/**
 * Connects one webview to its `TextDocument` (specification §7). The document is authoritative:
 * webview edits are applied through `WorkspaceEdit` only when they are based on the current
 * version; every other document change (undo, redo, other editors, the properties panel, disk) is
 * forwarded to the webview. Messages are processed strictly in order.
 */
export class EditorSession implements EditorSessionProbe {
  readonly sent: HostMessage[] = [];
  private queue: Promise<void> = Promise.resolve();
  private applying: { readonly id: number; readonly version: number } | undefined;
  private lastAcknowledged: number | undefined;
  private nextFlushToken = 1;
  private readonly flushes = new Map<number, () => void>();
  /** Cursor position reported by the webview, 0-based. */
  position = { line: 0, character: 0 };
  /** The webview has received the document; until then a reveal waits. */
  private initialized = false;
  /** The context last sent to the webview, to send it only when it changes. */
  private lastContext: string | undefined;
  private pendingReveal: number | undefined;

  constructor(
    readonly document: vscode.TextDocument,
    private readonly panel: vscode.WebviewPanel,
    private readonly host: SessionHost,
  ) {}

  get uri(): vscode.Uri {
    return this.document.uri;
  }

  /**
   * Asks the webview to send collected typing and resolves when it has been applied (or after a
   * timeout, if the webview does not answer). Used before save, undo, and redo.
   */
  flush(): Promise<void> {
    const token = this.nextFlushToken++;
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.flushes.delete(token);
        resolve();
      }, FLUSH_TIMEOUT_MS);
      this.flushes.set(token, () => {
        clearTimeout(timer);
        resolve();
      });
      this.post({ type: "flush", token });
    });
  }

  receive(raw: unknown): Promise<void> {
    const message = parseWebviewMessage(raw);
    if (!message) {
      // Malformed or hostile messages are dropped without side effects (§15).
      return this.queue;
    }
    this.queue = this.queue.then(() => this.handle(message)).catch(() => undefined);
    return this.queue;
  }

  post(message: HostMessage): void {
    this.sent.push(message);
    if (this.sent.length > 200) {
      this.sent.shift();
    }
    void this.panel.webview.postMessage(message);
  }

  /** Shows the editor and moves its cursor to the start of `line`. */
  revealLine(line: number): void {
    this.panel.reveal(undefined, false);
    if (this.initialized) {
      this.post({ type: "reveal", line });
    } else {
      this.pendingReveal = line;
    }
  }

  /** Called for every change of the document. */
  documentChanged(event: vscode.TextDocumentChangeEvent): void {
    if (event.contentChanges.length === 0) {
      return;
    }
    const applying = this.applying;
    if (applying && event.document.version === applying.version + 1) {
      this.applying = undefined;
      this.lastAcknowledged = applying.id;
      this.post({ type: "ack", id: applying.id, version: event.document.version });
      return;
    }
    this.post({
      type: "update",
      version: event.document.version,
      changes: event.contentChanges.map((change) => ({
        from: { line: change.range.start.line, character: change.range.start.character },
        to: { line: change.range.end.line, character: change.range.end.character },
        text: change.text,
      })),
    });
  }

  private pageField(): { page?: PageLocation } {
    const page = this.host.pageLocation(this, this.panel.webview);
    return page ? { page } : {};
  }

  sendSettings(): void {
    this.post({ type: "settings", settings: readSettings(this.document) });
  }

  /** Tells the webview whether the page is managed and where it lies, when that changed. */
  sendContext(): void {
    if (!this.initialized) {
      return;
    }
    const context = { managed: this.host.isManaged(this.uri), ...this.pageField() };
    const key = JSON.stringify(context);
    if (key !== this.lastContext) {
      this.lastContext = key;
      this.post({ type: "context", ...context });
    }
  }

  sendDiagnostics(): void {
    this.post({ type: "diagnostics", diagnostics: toDiagnostics(this.document.uri) });
  }

  private async handle(message: WebviewMessage): Promise<void> {
    switch (message.type) {
      case "ready":
        this.post({
          type: "init",
          version: this.document.version,
          text: this.document.getText(),
          settings: readSettings(this.document),
          labels: this.host.labels,
          ...this.pageField(),
        });
        this.initialized = true;
        this.sendContext();
        this.sendDiagnostics();
        if (this.pendingReveal !== undefined) {
          this.post({ type: "reveal", line: this.pendingReveal });
          this.pendingReveal = undefined;
        }
        return;
      case "flushed":
        // Messages are processed in order, so every edit sent before this answer is applied.
        this.flushes.get(message.token)?.();
        this.flushes.delete(message.token);
        return;
      case "selection":
        this.position = { line: message.line, character: message.character };
        this.host.selectionChanged(this);
        return;
      case "request":
        // Not awaited: an action such as save waits for a flush that is queued behind it.
        void this.host.act(this, message.action);
        return;
      case "openLink":
        void this.host.openLink(this, message.target);
        return;
      case "insertLink":
        // Not awaited: the author answers quick picks while typing continues to arrive.
        void this.host.insertLink(this, message.selection);
        return;
      case "complete":
        void this.host.complete(this, message.id, message.anchorsOf);
        return;
      case "insertImages":
        void this.host.insertImages(this, message.files, message.tooLarge);
        return;
      case "dropUris":
        void this.host.dropUris(this, message.uris);
        return;
      case "edit":
        await this.applyWebviewEdit(message);
        return;
    }
  }

  private async applyWebviewEdit(
    message: Extract<WebviewMessage, { type: "edit" }>,
  ): Promise<void> {
    if (message.baseVersion !== this.document.version) {
      this.post({ type: "reject", id: message.id });
      return;
    }
    const edit = new vscode.WorkspaceEdit();
    for (const change of message.changes) {
      const range = toRange(change);
      if (this.document.validateRange(range).isEqual(range)) {
        edit.replace(this.document.uri, range, change.text);
      } else {
        this.post({ type: "reject", id: message.id });
        return;
      }
    }
    this.applying = { id: message.id, version: this.document.version };
    const applied = await vscode.workspace.applyEdit(edit);
    this.applying = undefined;
    if (!applied) {
      this.post({ type: "reject", id: message.id });
    } else if (this.lastAcknowledged !== message.id) {
      // The edit did not change the text (for example, identical replacement): no change event.
      this.post({ type: "ack", id: message.id, version: this.document.version });
    }
  }
}
