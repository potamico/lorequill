import { type EditorView, WidgetType } from "@codemirror/view";
import { ADMONITION_ICONS, type AdmonitionHeader } from "../admonition-syntax";
import { toggleTask } from "../formatting";

/** The small widgets that stand for Markdown syntax in live preview (specification §8). */

export class HorizontalRuleWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }
  toDOM(): HTMLElement {
    const rule = document.createElement("span");
    rule.className = "cm-lq-hr";
    return rule;
  }
}

export class AdmonitionTitleWidget extends WidgetType {
  constructor(private readonly header: AdmonitionHeader) {
    super();
  }
  override eq(other: AdmonitionTitleWidget): boolean {
    return (
      other.header.title === this.header.title &&
      other.header.family === this.header.family &&
      other.header.collapsible === this.header.collapsible
    );
  }
  toDOM(): HTMLElement {
    const title = document.createElement("span");
    title.className = "cm-lq-adm-heading";
    const icon = document.createElement("span");
    icon.className = `codicon codicon-${ADMONITION_ICONS[this.header.family] ?? "edit"}`;
    icon.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.textContent = this.header.title;
    title.append(icon, text);
    if (this.header.collapsible) {
      const chevron = document.createElement("span");
      chevron.className = `codicon codicon-chevron-${this.header.marker === "???+" ? "down" : "right"} cm-lq-adm-chevron`;
      chevron.setAttribute("aria-hidden", "true");
      title.append(chevron);
    }
    return title;
  }
  /** A click puts the cursor on the marker line, which then shows its source. */
  override ignoreEvent(): boolean {
    return false;
  }
}

/** The title of a content tab, like the label of the open tab in the preview. */
export class TabTitleWidget extends WidgetType {
  constructor(private readonly title: string) {
    super();
  }
  override eq(other: TabTitleWidget): boolean {
    return other.title === this.title;
  }
  toDOM(): HTMLElement {
    const label = document.createElement("span");
    label.className = "cm-lq-tab-label";
    label.textContent = this.title;
    return label;
  }
  /** A click puts the cursor on the marker line, which then shows its source. */
  override ignoreEvent(): boolean {
    return false;
  }
}

/** A task-list checkbox; clicking it toggles the marker in the text (one undoable edit). */
export class CheckboxWidget extends WidgetType {
  constructor(private readonly checked: boolean) {
    super();
  }
  override eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked;
  }
  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-lq-task";
    box.checked = this.checked;
    box.addEventListener("mousedown", (event) => {
      // Keep the cursor where it is, so the widget stays visible while toggling.
      event.preventDefault();
      const spec = toggleTask(view.state, view.posAtDOM(box));
      if (spec) {
        view.dispatch(spec);
      }
    });
    box.addEventListener("click", (event) => {
      event.preventDefault();
    });
    return box;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

export class BulletWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }
  toDOM(): HTMLElement {
    const bullet = document.createElement("span");
    bullet.className = "cm-lq-bullet";
    bullet.textContent = "•";
    return bullet;
  }
}
