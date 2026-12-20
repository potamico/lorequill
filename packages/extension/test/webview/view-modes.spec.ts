import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  hostText,
  labels,
  openEditor,
  replaceInHost,
  runCommand,
  savedState,
  sendToEditor,
  sentMessages,
} from "./harness";

// The view modes `Edit`, `Both`, and `Preview`, the `Source` toggle, and the rendered preview.

const LONG = Array.from(
  { length: 80 },
  (_, index) => `## Section ${String(index)}\n\nText of section ${String(index)}.\n`,
).join("\n");

function button(page: Page, name: string): Locator {
  return page.getByRole("toolbar").getByRole("button", { name, exact: true });
}

function preview(page: Page): Locator {
  return page.locator("#preview");
}

async function scrollTop(locator: Locator): Promise<number> {
  return locator.evaluate((element) => (element as unknown as { scrollTop: number }).scrollTop);
}

async function scrollTo(locator: Locator, top: number): Promise<void> {
  await locator.evaluate((element, value) => {
    (element as unknown as { scrollTop: number }).scrollTop = value;
  }, top);
}

test("switches between Edit, Both, and Preview without touching the document", async ({ page }) => {
  const text = "# Title\n\nSome *text*.\n";
  await openEditor(page, text);
  await expect(button(page, labels.viewEdit)).toHaveAttribute("aria-pressed", "true");
  await expect(preview(page)).toBeHidden();

  await button(page, labels.viewPreview).click();
  await expect(preview(page).locator("h1")).toHaveText("Title");
  await expect(page.locator("#editor")).toBeHidden();
  await expect(button(page, labels.viewPreview)).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, labels.viewEdit)).toHaveAttribute("aria-pressed", "false");
  await expect(button(page, labels.bold)).toBeDisabled();
  await expect(button(page, labels.source)).toBeDisabled();
  await expect(button(page, labels.undo)).toBeEnabled();
  expect(await savedState(page)).toEqual({ viewMode: "view" });

  await button(page, labels.viewBoth).click();
  await expect(preview(page)).toBeVisible();
  await expect(page.locator("#editor")).toBeVisible();
  await expect(button(page, labels.bold)).toBeEnabled();

  await runCommand(page, "viewEdit");
  await expect(preview(page)).toBeHidden();
  expect(await savedState(page)).toEqual({ viewMode: "edit" });
  expect(await hostText(page)).toBe(text);
  expect(await sentMessages(page, "edit")).toEqual([]);
});

test("restores the view mode of an earlier session and ignores an unknown one", async ({
  page,
}) => {
  await openEditor(page, "# Title\n", { viewMode: "both" });
  await expect(preview(page).locator("h1")).toHaveText("Title");
  await expect(button(page, labels.viewBoth)).toHaveAttribute("aria-pressed", "true");

  await openEditor(page, "# Title\n", { viewMode: "other" });
  await expect(button(page, labels.viewEdit)).toHaveAttribute("aria-pressed", "true");
});

test("Both shows only the editor in a narrow window", async ({ page }) => {
  await openEditor(page, "# Title\n", { viewMode: "both" });
  await expect(preview(page)).toBeVisible();
  await page.setViewportSize({ width: 500, height: 700 });
  await expect(preview(page)).toBeHidden();
  await expect(button(page, labels.viewBoth)).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect(preview(page)).toBeVisible();
});

test("Source shows the Markdown as written", async ({ page }) => {
  await openEditor(page, "---\ntitle: A\n---\n\nSome **bold** text.\n");
  const line = page.locator(".cm-line", { hasText: "bold" });
  await expect(line).toHaveText("Some bold text.");
  await button(page, labels.source).click();
  await expect(button(page, labels.source)).toHaveAttribute("aria-pressed", "true");
  await expect(line).toHaveText("Some **bold** text.");
  await expect(page.locator(".cm-line").first()).toHaveText("---");
  await button(page, labels.source).click();
  await expect(line).toHaveText("Some bold text.");
});

test("the preview follows typing and changes of the host", async ({ page }) => {
  await openEditor(page, "First\n", { viewMode: "both" });
  await page.locator(".cm-line").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" typed");
  await expect(preview(page).locator("p", { hasText: "First typed" })).toBeVisible();
  await expect.poll(() => hostText(page)).toBe("First typed\n");
  await replaceInHost(page, "First", "Second");
  await expect(preview(page).locator("p", { hasText: "Second typed" })).toBeVisible();
});

test("Both scrolls editor and preview together, in both directions", async ({ page }) => {
  await openEditor(page, LONG, { viewMode: "both" });
  await expect(preview(page).locator("h2")).toHaveCount(80);
  const scroller = page.locator(".cm-scroller");

  await scrollTo(scroller, 1500);
  await expect.poll(() => scrollTop(preview(page))).toBeGreaterThan(300);

  // After the lock that ignores the echo of the first synchronization.
  await page.waitForTimeout(200);
  await scrollTo(preview(page), 0);
  await expect.poll(() => scrollTop(scroller)).toBeLessThan(50);
});

test("a chosen content tab stays chosen when the page is rendered again", async ({ page }) => {
  await openEditor(page, 'Text\n\n=== "A"\n\n    Alpha\n\n=== "B"\n\n    Beta\n', {
    viewMode: "view",
  });
  const tab = (name: string): Locator => preview(page).getByRole("tab", { name, exact: true });
  await expect(preview(page).getByText("Alpha")).toBeVisible();
  await tab("B").click();
  await expect(preview(page).getByText("Beta")).toBeVisible();
  await expect(preview(page).getByText("Alpha")).toBeHidden();

  await replaceInHost(page, "Text", "Changed");
  await expect(preview(page).getByText("Changed")).toBeVisible();
  await expect(tab("B")).toHaveAttribute("aria-selected", "true");
  await expect(preview(page).getByText("Beta")).toBeVisible();

  await tab("B").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab("A")).toBeFocused();
  await expect(preview(page).getByText("Alpha")).toBeVisible();
});

test("links in the preview open through the host, footnotes stay in the preview", async ({
  page,
}) => {
  await openEditor(page, "[other](other.md#part) and a note[^1].\n\n[^1]: The note.\n", {
    viewMode: "view",
  });
  await preview(page).getByText("1", { exact: true }).first().click();
  await preview(page).getByText("other").click();
  await expect.poll(() => sentMessages(page, "openLink")).toHaveLength(1);
  expect(await sentMessages(page, "openLink")).toEqual([
    { type: "openLink", target: "other.md#part" },
  ]);
});

test("reveal scrolls the preview to the line and focuses what is visible", async ({ page }) => {
  await openEditor(page, LONG, { viewMode: "view" });
  await expect(preview(page).locator("h2")).toHaveCount(80);
  await sendToEditor(page, { type: "reveal", line: 4 * 40 });
  await expect(preview(page).getByText("Section 40", { exact: true })).toBeInViewport();
  await expect(preview(page)).toBeFocused();

  await runCommand(page, "viewEdit");
  await sendToEditor(page, { type: "reveal", line: 4 * 60 });
  await expect(page.locator(".cm-lq-heading", { hasText: "Section 60" })).toBeInViewport();
  await expect(page.locator(".cm-content")).toBeFocused();
  // A line after the end is clamped.
  await sendToEditor(page, { type: "reveal", line: 100_000 });
  await expect(page.locator(".cm-line", { hasText: "Text of section 79" })).toBeInViewport();
});
