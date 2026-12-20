import { effectiveViewMode, readViewMode, type ViewMode } from "../view-mode";
import { readState, saveState } from "./vscode-api";

/** What is shown: the chosen mode, the one that fits the window, and the `Source` toggle. */
export interface ViewState {
  readonly chosen: ViewMode;
  readonly effective: ViewMode;
  readonly source: boolean;
}

/** Shows a view state. */
export interface ViewModeDisplay {
  /** Adds or removes the live-preview decorations; only called when that changes. */
  showLivePreview(live: boolean): void;
  showMode(state: ViewState): void;
}

/**
 * The view mode and the `Source` toggle (§8). The mode is remembered per editor in the webview
 * state. Switching never touches the document (AT 51): only decorations, the visibility of editor
 * and preview, and the preview's content change.
 */
export class ViewModes {
  private chosen: ViewMode = readViewMode(readState());
  private source = false;
  /** Whether live-preview decorations are currently configured; `undefined` before the first. */
  private live: boolean | undefined;

  constructor(private readonly display: ViewModeDisplay) {}

  /** The shown mode: in a narrow window, `Both` shows only the editor. */
  get effective(): ViewMode {
    return effectiveViewMode(this.chosen, document.body.clientWidth);
  }

  get livePreview(): boolean {
    return this.live === true;
  }

  choose(mode: ViewMode): void {
    this.chosen = mode;
    saveState({ viewMode: mode });
    this.apply();
  }

  toggleSource(): void {
    this.source = !this.source;
    this.apply();
  }

  /** Actions on the source need the editor, so `Preview` switches to editing first. */
  ensureEditing(): void {
    if (this.effective === "view") {
      this.choose("edit");
    }
  }

  /** Shows the chosen mode again, with newly configured decorations (after `init`). */
  restart(): void {
    this.live = undefined;
    this.apply();
  }

  /** The window has another width, which can show or hide the preview of `Both`. */
  resized(): void {
    if ((document.body.dataset.mode ?? "edit") !== this.effective) {
      this.apply();
    }
  }

  private apply(): void {
    const { effective } = this;
    document.body.dataset.mode = effective;
    // `Both` shows the same editor as `Edit` beside the preview; `Source` applies to both.
    const live = effective !== "view" && !this.source;
    if (live !== this.live) {
      this.live = live;
      this.display.showLivePreview(live);
    }
    this.display.showMode({ chosen: this.chosen, effective, source: this.source });
  }
}
