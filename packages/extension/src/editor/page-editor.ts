import {
  LIMITS,
  type EditorCommand,
  type EditorLabels,
  type HostAction,
  type PageLocation,
  type ImageFile,
  type ImageLink,
} from "@lorequill/editor";
import { posix } from "node:path";
import { realPathInside, resolveLinkDestination } from "@lorequill/markdown";
import * as vscode from "vscode";
import { untrustedHtml, webviewHtml } from "./editor-html";
import { EditorSession, type EditorSessionProbe, type SessionHost } from "./editor-session";
import { readLabels } from "./editor-settings";
import type { LinkService } from "./link-service";
import type { DisposableLike } from "../core/disposable";
import type { Translate } from "../core/i18n";
import { ImageStore, type ImagePlace } from "./image-store";
import { findAnchorLine } from "../core/outline";
import { countWords, readingMinutes } from "../core/page-stats";
import { pathInside } from "../folders/uri-paths";

/** View type of the Lorequill page editor (specification §8, decision D23). */
export const PAGE_EDITOR_VIEW_TYPE = "lorequill.pageEditor";

/**
 * The Lorequill page editor: a CodeMirror webview over the ordinary `TextDocument`, so native
 * save, undo, redo, Auto Save, hot exit, and **Reopen Editor With…** keep working (§7, §8).
 */
export class PageEditorProvider
  implements vscode.CustomTextEditorProvider, vscode.Disposable, SessionHost
{
  private readonly sessions = new Set<EditorSession>();
  private active: EditorSession | undefined;
  private readonly activeEmitter = new vscode.EventEmitter<void>();
  private readonly cursorEmitter = new vscode.EventEmitter<void>();
  /** Fires when another Lorequill editor becomes active, or none is active anymore. */
  readonly onDidChangeActivePage = this.activeEmitter.event;
  /** Fires when the cursor of the active Lorequill editor moves. */
  readonly onDidChangeCursor = this.cursorEmitter.event;
  private readonly subscriptions: DisposableLike[];
  private readonly positionItem: vscode.StatusBarItem;
  private readonly statsItem: vscode.StatusBarItem;
  private statsTimer: ReturnType<typeof setTimeout> | undefined;

  readonly labels: EditorLabels;
  private readonly images: ImageStore;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly translate: Translate,
    /** The content root that contains a page, if the page belongs to a ready folder. */
    private readonly contentRootOf: (uri: vscode.Uri) => vscode.Uri | undefined = () => undefined,
    private readonly links?: LinkService,
    /** Whether a file belongs to a folder with a ready profile. */
    readonly isManaged: (uri: vscode.Uri) => boolean = () => false,
    /** The profile's `content.images` for a page of a ready folder, if it sets one. */
    private readonly imagesOf: (uri: vscode.Uri) => string | undefined = () => undefined,
  ) {
    this.labels = readLabels(translate);
    this.images = new ImageStore(translate);
    // Status bar (§8): line and column, words and reading time, and the document save state.
    this.positionItem = vscode.window.createStatusBarItem(
      "lorequill.position",
      vscode.StatusBarAlignment.Right,
      100,
    );
    this.positionItem.name = "Lorequill";
    this.statsItem = vscode.window.createStatusBarItem(
      "lorequill.pageStats",
      vscode.StatusBarAlignment.Right,
      99,
    );
    this.statsItem.name = "Lorequill";
    this.subscriptions = [
      this.positionItem,
      this.statsItem,
      this.activeEmitter,
      this.cursorEmitter,
      vscode.workspace.onDidChangeTextDocument((event) => {
        for (const session of this.sessions) {
          if (session.uri.toString() === event.document.uri.toString()) {
            session.documentChanged(event);
          }
        }
        if (this.active?.uri.toString() === event.document.uri.toString()) {
          this.scheduleStats();
        }
      }),
      vscode.workspace.onDidSaveTextDocument((document) => {
        if (this.active?.uri.toString() === document.uri.toString()) {
          this.updateStats();
        }
      }),
      // Collected typing must reach the document before it is written (§7: Save writes the buffer).
      vscode.workspace.onWillSaveTextDocument((event) => {
        const sessions = [...this.sessions].filter(
          (session) => session.uri.toString() === event.document.uri.toString(),
        );
        if (sessions.length > 0) {
          event.waitUntil(Promise.all(sessions.map((session) => session.flush())));
        }
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration("editor") ||
          event.affectsConfiguration("lorequill.editor")
        ) {
          this.sessions.forEach((session) => {
            session.sendSettings();
          });
        }
      }),
      vscode.languages.onDidChangeDiagnostics((event) => {
        const changed = new Set(event.uris.map((uri) => uri.toString()));
        for (const session of this.sessions) {
          if (changed.has(session.uri.toString())) {
            session.sendDiagnostics();
          }
        }
      }),
    ];
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    if (!vscode.workspace.isTrusted) {
      // Managed editing needs a trusted workspace (§15); the text editor stays available.
      panel.webview.options = { enableScripts: false };
      panel.webview.html = untrustedHtml(this.translate);
      return;
    }
    // Images of the rendered preview load from the page's workspace folder. The folder is known
    // when the editor is restored at startup, before the profile is loaded; the renderer itself
    // only produces image URIs inside the content root (§8).
    // A file opened without a workspace folder may load images from its own directory.
    const folder =
      vscode.workspace.getWorkspaceFolder(document.uri)?.uri ??
      vscode.Uri.joinPath(document.uri, "..");
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist", "webview"), folder],
    };
    const session = new EditorSession(document, panel, this);
    this.sessions.add(session);
    if (panel.active) {
      this.setActive(session);
    }
    const disposables = [
      panel.webview.onDidReceiveMessage((message: unknown) => {
        void session.receive(message);
      }),
      panel.onDidChangeViewState(() => {
        if (panel.active) {
          this.setActive(session);
        } else if (this.active === session) {
          this.setActive(undefined);
        }
      }),
    ];
    panel.onDidDispose(() => {
      this.sessions.delete(session);
      if (this.active === session) {
        this.setActive(undefined);
      }
      disposables.forEach((disposable) => {
        disposable.dispose();
      });
    });
    panel.webview.html = webviewHtml(panel.webview, this.extensionUri);
  }

  /** Tells every open editor its context again, after a profile or the page list changed. */
  refreshContext(): void {
    this.sessions.forEach((session) => {
      session.sendContext();
    });
  }

  /** Opens find or replace, or switches the view mode, in the active Lorequill editor. */
  runCommand(command: EditorCommand): void {
    this.active?.post({ type: "command", command });
  }

  /** Undo or redo in the active Lorequill editor, after its collected typing has been applied. */
  async undoRedo(command: "undo" | "redo"): Promise<void> {
    await this.active?.flush();
    await vscode.commands.executeCommand(command);
  }

  async act(session: EditorSession, action: HostAction): Promise<void> {
    switch (action) {
      case "undo":
      case "redo":
        if (this.active === session) {
          await vscode.commands.executeCommand(action);
        }
        return;
      case "save":
        await session.document.save();
        return;
      case "checkPages":
        await vscode.commands.executeCommand("lorequill.checkPages");
        return;
      case "commit":
        await vscode.commands.executeCommand("lorequill.commit");
        return;
      case "submit":
        await vscode.commands.executeCommand("lorequill.submit");
        return;
      case "openAsText":
        await vscode.commands.executeCommand("vscode.openWith", session.uri, "default");
        return;
      case "showProperties":
        // VS Code contributes a focus command for every view.
        await vscode.commands.executeCommand("lorequill.properties.focus");
        return;
    }
  }

  /**
   * Opens the target of a Ctrl+clicked link (§8). The destination is resolved like the
   * `relative-links` check resolves it: relative to the page, inside the content root (or the
   * workspace folder for pages outside it). Pages open in the Lorequill editor and jump to the
   * heading of a fragment; other files open in VS Code; `http:`, `https:`, and `mailto:` links go
   * through VS Code's external opener with its link protection.
   */
  async openLink(session: EditorSession, target: string): Promise<void> {
    const root =
      this.contentRootOf(session.uri) ?? vscode.workspace.getWorkspaceFolder(session.uri)?.uri;
    const relative = root && pathInside(root, session.uri);
    const inside = root !== undefined && relative !== undefined && relative !== "";
    const base = inside ? root : vscode.Uri.joinPath(session.uri, "..");
    const sourcePath = inside ? relative : posix.basename(session.uri.path);
    const destination = resolveLinkDestination(sourcePath, target);
    switch (destination.kind) {
      case "external":
        await vscode.env.openExternal(vscode.Uri.parse(target, true));
        return;
      case "same-page":
        this.revealAnchor(session, destination.fragment);
        return;
      case "invalid":
        void vscode.window.showWarningMessage(
          this.translate("editor.link.unsupported", { target }),
        );
        return;
      case "path":
        break;
    }
    let uri = vscode.Uri.joinPath(base, ...destination.path.split("/"));
    try {
      if ((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.Directory) {
        // A directory link opens its index page, as MkDocs serves it.
        uri = vscode.Uri.joinPath(uri, "index.md");
        await vscode.workspace.fs.stat(uri);
      }
    } catch {
      void vscode.window.showWarningMessage(this.translate("editor.link.notFound", { target }));
      return;
    }
    // The destination stays inside `base`, but a symbolic link on the way could lead outside.
    if (uri.scheme === "file" && (await realPathInside(base.fsPath, uri.fsPath)) === undefined) {
      void vscode.window.showWarningMessage(this.translate("editor.link.outside", { target }));
      return;
    }
    if (!uri.path.toLowerCase().endsWith(".md")) {
      await vscode.commands.executeCommand("vscode.open", uri);
      return;
    }
    await vscode.commands.executeCommand("vscode.openWith", uri, PAGE_EDITOR_VIEW_TYPE);
    const opened =
      this.active?.uri.toString() === uri.toString()
        ? this.active
        : [...this.sessions].find((candidate) => candidate.uri.toString() === uri.toString());
    if (opened && destination.fragment) {
      this.revealAnchor(opened, destination.fragment);
    }
  }

  /**
   * Images of the preview load from the content root of a managed page. A plain Markdown file
   * loads them from its workspace folder, or from its own directory without a workspace folder.
   */
  pageLocation(session: EditorSession, webview: vscode.Webview): PageLocation | undefined {
    const root =
      this.contentRootOf(session.uri) ??
      vscode.workspace.getWorkspaceFolder(session.uri)?.uri ??
      vscode.Uri.joinPath(session.uri, "..");
    const path = pathInside(root, session.uri);
    if (!path) {
      return undefined;
    }
    const base = webview.asWebviewUri(root).toString();
    return { path, resourceBase: base.endsWith("/") ? base : `${base}/` };
  }

  private revealAnchor(session: EditorSession, fragment: string): void {
    if (fragment === "") {
      session.revealLine(0);
      return;
    }
    const line = findAnchorLine(session.document.getText(), fragment);
    if (line === undefined) {
      void vscode.window.showWarningMessage(
        this.translate("editor.link.anchorNotFound", { anchor: fragment }),
      );
    } else {
      session.revealLine(line);
    }
  }

  selectionChanged(session: EditorSession): void {
    if (session === this.active) {
      this.updatePosition();
      this.cursorEmitter.fire();
    }
  }

  async insertLink(session: EditorSession, selection: string): Promise<void> {
    const link = await this.links?.pick(session.uri, selection, { plain: true });
    if (link) {
      session.post({ type: "insertLink", text: link.text, destination: link.destination });
    }
  }

  /** Stores pasted or dropped images and lets the webview insert their links (#68). */
  async insertImages(
    session: EditorSession,
    files: readonly ImageFile[],
    tooLarge: number,
  ): Promise<void> {
    const place = this.imagePlace(session.uri);
    if (place) {
      this.postImages(session, await this.images.store(place, files, tooLarge));
    }
  }

  /** Links or copies images dropped from VS Code's Explorer (#68). */
  async dropUris(session: EditorSession, uris: readonly string[]): Promise<void> {
    const place = this.imagePlace(session.uri);
    if (place) {
      this.postImages(session, await this.images.link(place, uris));
    }
  }

  private postImages(session: EditorSession, images: readonly ImageLink[]): void {
    if (images.length > 0) {
      session.post({ type: "insertImages", images });
    }
  }

  /**
   * Where a page's images go: below its content root, or for a plain file below its workspace
   * folder, or its own directory without one, like the images of the preview.
   */
  private imagePlace(uri: vscode.Uri): ImagePlace | undefined {
    const contentRoot = this.contentRootOf(uri);
    const root =
      contentRoot ??
      vscode.workspace.getWorkspaceFolder(uri)?.uri ??
      vscode.Uri.joinPath(uri, "..");
    const pagePath = pathInside(root, uri);
    if (pagePath === undefined || pagePath === "") {
      return undefined;
    }
    const images = contentRoot ? this.imagesOf(uri) : undefined;
    return { root, pagePath, ...(images === undefined ? {} : { images }) };
  }

  async complete(session: EditorSession, id: number, anchorsOf: string | undefined): Promise<void> {
    const items = (await this.links?.completions(session.uri, anchorsOf, { plain: true })) ?? [];
    session.post({ type: "completions", id, items: items.slice(0, LIMITS.maxCompletions) });
  }

  /** The document and cursor line of the active Lorequill editor, if one is active. */
  activePage(): { readonly document: vscode.TextDocument; readonly line: number } | undefined {
    return this.active && { document: this.active.document, line: this.active.position.line };
  }

  /** Moves the cursor of the active Lorequill editor to `line` and focuses it. */
  revealLine(line: number): void {
    this.active?.revealLine(line);
  }

  /** Open sessions, for integration tests. */
  probes(): readonly EditorSessionProbe[] {
    return [...this.sessions];
  }

  private setActive(session: EditorSession | undefined): void {
    if (this.active === session) {
      return;
    }
    this.active = session;
    this.activeEmitter.fire();
    if (session) {
      this.updatePosition();
      this.updateStats();
      this.positionItem.show();
      this.statsItem.show();
    } else {
      this.positionItem.hide();
      this.statsItem.hide();
    }
  }

  private updatePosition(): void {
    if (!this.active) {
      return;
    }
    const { line, character } = this.active.position;
    this.positionItem.text = this.translate("status.position", {
      line: line + 1,
      column: character + 1,
    });
  }

  private scheduleStats(): void {
    clearTimeout(this.statsTimer);
    this.statsTimer = setTimeout(() => {
      this.updateStats();
    }, 300);
  }

  private updateStats(): void {
    if (!this.active) {
      return;
    }
    const words = countWords(this.active.document.getText());
    const state = this.translate(this.active.document.isDirty ? "status.unsaved" : "status.saved");
    this.statsItem.text = `${this.translate("status.words", { words, minutes: readingMinutes(words) })} · ${state}`;
  }

  dispose(): void {
    clearTimeout(this.statsTimer);
    this.subscriptions.forEach((subscription) => {
      subscription.dispose();
    });
  }
}
