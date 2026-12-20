import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  cell,
  hostText,
  labels,
  openEditor,
  runCommand,
  sendToEditor,
  sentMessages,
} from "./harness";

// What the editor sends to its host, and how it reacts to the host's messages.

function button(page: Page, name: string): Locator {
  return page.getByRole("toolbar").getByRole("button", { name, exact: true });
}

/** Puts the cursor at the end of the first line. */
async function clickFirstLine(page: Page): Promise<void> {
  await page.locator(".cm-line").first().click();
  await page.keyboard.press("End");
}

test("an action sends collected typing first", async ({ page }) => {
  await openEditor(page, "Text\n");
  await clickFirstLine(page);
  await page.keyboard.type(" more");
  await button(page, labels.save).click();
  await expect
    .poll(() => sentMessages(page, "request"))
    .toEqual([{ type: "request", action: "save" }]);
  const types = (await sentMessages(page)).map(({ type }) => type);
  expect(types.indexOf("edit")).toBeGreaterThan(-1);
  expect(types.indexOf("edit")).toBeLessThan(types.indexOf("request"));
  await expect.poll(() => hostText(page)).toBe("Text more\n");
});

test("flush sends collected typing and then answers with the token", async ({ page }) => {
  await openEditor(page, "Text\n");
  await clickFirstLine(page);
  await page.keyboard.type("!");
  await sendToEditor(page, { type: "flush", token: 7 });
  await expect.poll(() => sentMessages(page, "flushed")).toEqual([{ type: "flushed", token: 7 }]);
  const types = (await sentMessages(page)).map(({ type }) => type);
  expect(types.indexOf("edit")).toBeGreaterThan(-1);
  expect(types.indexOf("edit")).toBeLessThan(types.indexOf("flushed"));
});

test("reports the cursor position", async ({ page }) => {
  await openEditor(page, "First\nSecond\n");
  await clickFirstLine(page);
  await expect
    .poll(async () => (await sentMessages(page, "selection")).at(-1))
    .toEqual({ type: "selection", line: 0, character: 5 });
});

test("toolbar buttons format the text", async ({ page }) => {
  await openEditor(page, "word\n");
  await page.locator(".cm-line").first().dblclick();
  await button(page, labels.bold).click();
  await button(page, labels.save).click();
  await expect.poll(() => hostText(page)).toBe("**word**\n");
  await button(page, labels.heading2).click();
  await button(page, labels.save).click();
  await expect.poll(() => hostText(page)).toBe("## **word**\n");
});

test("Insert Link sends the selection and inserts the host's answer", async ({ page }) => {
  await openEditor(page, "word\n");
  await page.locator(".cm-line").first().dblclick();
  await button(page, labels.link).click();
  await expect
    .poll(() => sentMessages(page, "insertLink"))
    .toEqual([{ type: "insertLink", selection: "word" }]);
  // The answer needs the source, so `Preview` switches to editing.
  await runCommand(page, "viewPreview");
  await expect(page.locator("#editor")).toBeHidden();
  await sendToEditor(page, { type: "insertLink", text: "Page", destination: "page.md" });
  await expect(page.locator("#editor")).toBeVisible();
  await button(page, labels.save).click();
  await expect.poll(() => hostText(page)).toContain("](page.md)");
});

test("find and replace switch from Preview to editing", async ({ page }) => {
  await openEditor(page, "word\n", { viewMode: "view" });
  await runCommand(page, "find");
  await expect(page.locator("#editor")).toBeVisible();
  await expect(page.locator(".cm-search input[name=search]")).toBeVisible();
  await runCommand(page, "replace");
  await expect(page.locator(".cm-search input[name=replace]")).toBeFocused();
});

test("applies changed settings", async ({ page }) => {
  await openEditor(page, "Text\n");
  const variable = (name: string): Promise<string> =>
    page
      .locator("html")
      .evaluate(
        (element, key) =>
          (
            element as unknown as { style: { getPropertyValue(name: string): string } }
          ).style.getPropertyValue(key),
        name,
      );
  expect(await variable("--lorequill-max-width")).toBe("none");
  await sendToEditor(page, {
    type: "settings",
    settings: { fontFamily: "serif", fontSize: 20, tabSize: 2, wordWrap: false, maxTextWidth: 700 },
  });
  await expect.poll(() => variable("--lorequill-font-size")).toBe("20px");
  expect(await variable("--lorequill-font-family")).toBe("serif");
  expect(await variable("--lorequill-max-width")).toBe("700px");
});

test("shows diagnostics and skips those outside the document", async ({ page }) => {
  await openEditor(page, "Text here\n");
  const diagnostic = (line: number, from: number, to: number): Record<string, unknown> => ({
    from: { line, character: from },
    to: { line, character: to },
    severity: "error",
    message: "Problem",
  });
  await sendToEditor(page, {
    type: "diagnostics",
    diagnostics: [diagnostic(0, 0, 4), diagnostic(50, 0, 4)],
  });
  await expect(page.locator(".cm-lintRange-error")).toHaveText(["Text"]);
});

test("Ctrl+click on a link and a click on the front matter line ask the host", async ({ page }) => {
  await openEditor(page, "---\ntitle: A\n---\n\nSee [other](other.md).\n");
  await page.locator(".cm-line .lq-md-link", { hasText: "other" }).click({
    modifiers: ["ControlOrMeta"],
  });
  await expect
    .poll(() => sentMessages(page, "openLink"))
    .toEqual([{ type: "openLink", target: "other.md" }]);
  await page.locator(".cm-lq-front-matter").click();
  await expect
    .poll(() => sentMessages(page, "request"))
    .toEqual([{ type: "request", action: "showProperties" }]);
});

test("link completion asks the host and offers its answer", async ({ page }) => {
  await openEditor(page, "[a]()\n");
  await clickFirstLine(page);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("o");
  await expect.poll(() => sentMessages(page, "complete")).toHaveLength(1);
  const [request] = await sentMessages(page, "complete");
  await sendToEditor(page, {
    type: "completions",
    id: request?.id,
    items: [{ label: "other.md", detail: "Other" }],
  });
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("other.md");
});

test("the table button inserts a table outside one and opens the tools inside", async ({
  page,
}) => {
  await openEditor(page, "Text\n");
  await clickFirstLine(page);
  await expect(button(page, labels.table)).toHaveAttribute("aria-haspopup", "false");
  await button(page, labels.table).click();
  await button(page, labels.save).click();
  await expect.poll(() => hostText(page)).toContain(`| ${labels.tableHeader1} `);
  await cell(page, 1, 0).click();
  await expect(button(page, labels.tableTools)).toHaveAttribute("aria-haspopup", "menu");
  await button(page, labels.tableTools).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
});
