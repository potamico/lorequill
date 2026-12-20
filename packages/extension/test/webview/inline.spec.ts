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
