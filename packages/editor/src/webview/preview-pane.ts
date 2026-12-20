import type { Text } from "@codemirror/state";
import type { PreviewContext } from "../render";
import { buildAnchors, type LineAnchor } from "../scroll-sync";
import { PreviewRenderer } from "./preview-renderer";
import { PreviewTabs } from "./preview-tabs";

/** What the preview needs from the rest of the webview. */
export interface PreviewPaneHost {
  /** The text to render. */
  document(): Text;
  /** Whether the preview is shown; a hidden preview is not rendered. */
  visible(): boolean;
  /** A link in the preview was clicked. */
  linkClicked(target: string): void;
}

/** The rendered preview of `Both` and `Preview`, beside the editor (§8). */
export class PreviewPane {
  /** The scrolling element. */
  readonly element = document.createElement("div");
  private readonly approximation = document.createElement("p");
  private readonly body = document.createElement("div");
  private readonly tabs = new PreviewTabs(this.body, () => {
    this.forgetAnchors();
  });
  private readonly renderer = new PreviewRenderer((html) => {
    this.show(html);
  });
  private context: PreviewContext = {};
  private dirty = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private anchorCache: LineAnchor[] | undefined;
  /** Actions that need the rendered preview of the current text, such as scrolling to a line. */
  private afterRender: (() => void)[] = [];

  constructor(private readonly host: PreviewPaneHost) {
    this.element.id = "preview";
    this.element.tabIndex = 0;
    this.approximation.className = "lq-approximation";
    this.body.className = "lq-preview-body";
    this.element.append(this.approximation, this.body);
    // Opening or closing a collapsible block moves everything below it.
    this.body.addEventListener(
      "toggle",
      () => {
        this.forgetAnchors();
      },
      true,
    );
    this.body.addEventListener("click", (event) => {
      this.activate(event, true);
    });
    this.body.addEventListener("keydown", (event) => {
      this.activate(event, event.key === "Enter");
    });
  }

  setLabels(name: string, approximation: string): void {
    this.approximation.textContent = approximation;
    this.element.setAttribute("aria-label", name);
  }

  /** Sets the page's place, which images depend on; the next render uses it. */
  setContext(context: PreviewContext): void {
    this.context = context;
    this.dirty = true;
  }

  /** Renders the preview after a typing pause, and only while it is visible. */
  schedule(): void {
    this.dirty = true;
    if (!this.host.visible()) {
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.renderNow();
    }, 250);
  }

  renderNow(): void {
    clearTimeout(this.timer);
    if (!this.dirty) {
      return;
    }
    this.dirty = false;
    this.renderer.render(this.host.document().toString(), this.context);
  }

  /** Runs `action` once the preview shows the current text: now, or when the render arrives. */
  whenReady(action: () => void): void {
    this.renderNow();
    if (this.renderer.busy) {
      this.afterRender.push(action);
    } else {
      action();
    }
  }

  /** Positions of the preview's blocks, measured once per render or resize. */
  anchors(): readonly LineAnchor[] {
    if (!this.anchorCache) {
      const origin = this.element.getBoundingClientRect().top - this.element.scrollTop;
      const blocks: LineAnchor[] = [];
      for (const element of this.body.querySelectorAll<HTMLElement>("[data-line]")) {
        // Blocks in hidden tabs have no position.
        if (element.getClientRects().length === 0) {
          continue;
        }
        blocks.push({
          line: Number(element.dataset.line),
          top: element.getBoundingClientRect().top - origin,
        });
      }
      this.anchorCache = buildAnchors(
        blocks,
        this.host.document().lines,
        this.element.scrollHeight,
      );
    }
    return this.anchorCache;
  }

  /** The layout changed: the block positions are measured again when they are needed. */
  forgetAnchors(): void {
    this.anchorCache = undefined;
  }

  /**
   * Scrolls to the target of a link such as `#fn-1`; false if it is not in the preview. Footnotes
   * live only in the preview; everything else is resolved by the host.
   */
  showLocalTarget(target: string): boolean {
    if (!target.startsWith("#")) {
      return false;
    }
    let id: string;
    try {
      id = `user-content-${decodeURIComponent(target.slice(1))}`;
    } catch {
      return false;
    }
    const local = document.getElementById(id);
    if (!local || !this.body.contains(local)) {
      return false;
    }
    local.scrollIntoView({ block: "center" });
    return true;
  }

  private show(html: string): void {
    // The HTML comes from the sanitizing renderer; page content is never inserted unescaped.
    this.body.innerHTML = html;
    this.tabs.restore();
    this.forgetAnchors();
    if (!this.renderer.busy && !this.dirty) {
      const actions = this.afterRender;
      this.afterRender = [];
      for (const action of actions) {
        action();
      }
    }
  }

  /** Handles a click or key on a tab, or on a link if `opensLinks`. */
  private activate(event: Event, opensLinks: boolean): void {
    if (this.tabs.handle(event)) {
      event.preventDefault();
      return;
    }
    const element = event.target instanceof Element ? event.target.closest("[data-lq-href]") : null;
    const target = element instanceof HTMLElement ? element.dataset.lqHref : undefined;
    if (opensLinks && target !== undefined) {
      event.preventDefault();
      this.host.linkClicked(target);
    }
  }
}
