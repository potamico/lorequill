import { expect, test } from "@playwright/test";
import { openEditor } from "./harness";

// Inline Markdown in `Edit` (specification §8), as the author sees it in Chromium.

test("strikethrough with one or two tildes is struck through and its tildes are hidden", async ({
  page,
}) => {
  await openEditor(page, "# Title\n\n~~struck through~~ and ~single tilde~.\n");
  const line = page.locator(".cm-line").nth(2);
  await expect(line.locator(".lq-md-strikethrough")).toHaveText(["struck through", "single tilde"]);
  await expect(line).toHaveText("struck through and single tilde.");
});

test("a nested quote has one bar per level", async ({ page }) => {
  await openEditor(page, "Text\n\n> Outer\n>\n> > Inner\n> >\n> > > Third\n>\n> Outer again\n");
  const padding = (text: string): Promise<string> =>
    page.locator(".cm-lq-quote", { hasText: text }).evaluate(
      (element) =>
        (
          globalThis as unknown as {
            getComputedStyle(target: unknown): { paddingLeft: string };
          }
        ).getComputedStyle(element).paddingLeft,
    );
  expect(await padding("Inner")).toBe("36px");
  expect(await padding("Third")).toBe("56px");
  expect(await padding("Outer again")).toBe("16px");
});

test("an admonition in a list item is indented like the item's text", async ({ page }) => {
  await openEditor(
    page,
    "Text\n\n- A list:\n\n    !!! tip\n        In the item.\n\n!!! note\n    Outside.\n",
  );
  const left = async (text: string): Promise<number> =>
    (await page.locator(".cm-lq-adm", { hasText: text }).boundingBox())?.x ?? 0;
  const outside = await left("Outside.");
  expect(await left("In the item.")).toBeGreaterThan(outside + 20);
  expect(await left("Tip")).toBe(await left("In the item."));
  // The source indentation does not indent the text inside the box a second time.
  await expect(page.locator(".cm-lq-adm", { hasText: "In the item." })).toHaveText("In the item.");
});

test("content tabs show their title and their content as Markdown", async ({ page }) => {
  await openEditor(
    page,
    'Text\n\n=== "Linux"\n    ```sh\n    ls\n    ```\n\n=== "Other"\n    Some **bold** text.\n\n    !!! note\n        Inside.\n\nAfter\n',
  );
  await expect(page.locator(".cm-lq-tab-label")).toHaveText(["Linux", "Other"]);
  await expect(page.locator(".cm-lq-tab.cm-lq-code-block", { hasText: "ls" })).toHaveText("ls");
  await expect(page.locator(".cm-lq-tab", { hasText: "Some" })).toHaveText("Some bold text.");
  await expect(page.locator(".cm-lq-tab.cm-lq-adm", { hasText: "Inside." })).toBeVisible();
  await expect(page.locator(".cm-line", { hasText: "After" })).not.toHaveClass(/cm-lq-tab/);

  // With the cursor on it, the marker line shows its source and can be edited.
  await page.locator(".cm-lq-tab-label", { hasText: "Other" }).click();
  await expect(page.locator(".cm-line", { hasText: "Other" })).toHaveText('=== "Other"');
});

test("a click on the title of an admonition shows its source", async ({ page }) => {
  await openEditor(page, 'Text\n\n!!! note "Title"\n    Inside.\n');
  await page.locator(".cm-lq-adm-heading").click();
  await expect(page.locator(".cm-line", { hasText: "Title" })).toHaveText('!!! note "Title"');
});

test("a tab in a list item is indented like the item's text", async ({ page }) => {
  await openEditor(
    page,
    'Text\n\n- Item\n\n    === "A"\n        In the item.\n\n!!! note\n    Box\n',
  );
  const left = async (text: string): Promise<number> =>
    (await page.locator(".cm-line", { hasText: text }).boundingBox())?.x ?? 0;
  const tab = page.locator(".cm-lq-tab", { hasText: "In the item." });
  expect(await left("In the item.")).toBeGreaterThan((await left("Box")) + 20);
  await expect(tab).toHaveCSS("padding-left", "0px");
});
