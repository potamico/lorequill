/**
 * The content tabs of the rendered preview. The chosen tab of each group (by group order) is kept
 * while the page is rendered again.
 */
export class PreviewTabs {
  private readonly chosen = new Map<number, number>();

  constructor(
    private readonly body: HTMLElement,
    /** A tab was shown or hidden, which moves the blocks below it. */
    private readonly onChange: () => void,
  ) {}

  /** Shows the chosen tabs again after the preview was rendered. */
  restore(): void {
    this.groups().forEach((group, position) => {
      const chosen = this.chosen.get(position);
      if (chosen !== undefined) {
        this.select(group, chosen);
      }
    });
  }

  /** Switches to the clicked tab, or with the arrow keys to the neighbouring one; true if handled. */
  handle(event: Event): boolean {
    const label = event.target instanceof Element ? event.target.closest(".lq-tab-label") : null;
    const bar = label?.parentElement;
    const group = bar?.parentElement;
    if (!(label instanceof HTMLElement) || !bar || !group?.classList.contains("lq-tabs")) {
      return false;
    }
    const labels = Array.from(bar.children);
    let index = labels.indexOf(label);
    if (event instanceof KeyboardEvent) {
      if (event.key === "ArrowRight") {
        index = (index + 1) % labels.length;
      } else if (event.key === "ArrowLeft") {
        index = (index - 1 + labels.length) % labels.length;
      } else if (event.key !== "Enter" && event.key !== " ") {
        return false;
      }
    }
    this.select(group, index);
    this.chosen.set(this.groups().indexOf(group), index);
    (labels[index] as HTMLElement | undefined)?.focus();
    return true;
  }

  private groups(): HTMLElement[] {
    return Array.from(this.body.querySelectorAll<HTMLElement>(".lq-tabs"));
  }

  /** Shows tab `index` of `group`: label and panel are found by position. */
  private select(group: HTMLElement, index: number): void {
    const labels = group.querySelectorAll<HTMLElement>(":scope > .lq-tab-bar > .lq-tab-label");
    const panels = group.querySelectorAll<HTMLElement>(":scope > .lq-tab");
    if (index < 0 || index >= labels.length) {
      return;
    }
    labels.forEach((label, position) => {
      const active = position === index;
      label.classList.toggle("lq-tab-active", active);
      label.setAttribute("aria-selected", String(active));
      label.tabIndex = active ? 0 : -1;
    });
    panels.forEach((panel, position) => {
      panel.classList.toggle("lq-tab-active", position === index);
    });
    this.onChange();
  }
}
