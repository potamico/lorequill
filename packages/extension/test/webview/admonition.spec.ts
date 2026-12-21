import { expect, test } from "@playwright/test";
import { hostText, labels, openEditor, runCommand } from "./harness";

// Insert admonitions, a collapsible block, and content tabs from the toolbar (#71).

test("inserts an admonition from the toolbar menu with its text selected", async ({ page }) => {
  await openEditor(page, "Intro\n");
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  const button = page
    .getByRole("toolbar")
    .getByRole("button", { name: labels.admonition, exact: true });
  await button.click();

  const menu = page.getByRole("menu", { name: labels.admonition });
  await expect(menu).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByRole("menuitem", { name: labels.admonitionNote })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  await expect(menu).toBeHidden();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  // The placeholder is selected, so typing replaces it.
  await page.keyboard.type("Remember this");
  await expect.poll(() => hostText(page)).toBe("Intro\n\n!!! tip\n    Remember this\n");
});

test("wraps the selected lines in content tabs from the command", async ({ page }) => {
  await openEditor(page, "Intro\n\nFirst\nSecond\n");
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Shift+ArrowUp");

  await runCommand(page, "insertAdmonition");
  const menu = page.getByRole("menu", { name: labels.admonition });
  await expect(menu).toBeVisible();
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: labels.contentTabs })).toBeFocused();
  await page.keyboard.press("Enter");

  await expect
    .poll(() => hostText(page))
    .toBe(
      `Intro\n\n=== "${labels.contentTab1}"\n\n    First\n    Second\n\n=== "${labels.contentTab2}"\n\n    ${labels.containerText}\n`,
    );
});

test("closes the menu with Escape without changing the page", async ({ page }) => {
  await openEditor(page, "Text\n");
  await page.locator(".cm-content").click();
  await runCommand(page, "insertAdmonition");
  const menu = page.getByRole("menu", { name: labels.admonition });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");

  await expect(menu).toBeHidden();
  await expect(page.locator(".cm-content")).toBeFocused();
  expect(await hostText(page)).toBe("Text\n");
});

test("offers no admonitions in Preview", async ({ page }) => {
  await openEditor(page, "Text\n");
  await runCommand(page, "viewPreview");
  const button = page
    .getByRole("toolbar")
    .getByRole("button", { name: labels.admonition, exact: true });
  await expect(button).toBeDisabled();

  await runCommand(page, "insertAdmonition");
  await expect(page.getByRole("menu")).toHaveCount(0);
});
