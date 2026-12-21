import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { contentRoot, labels, openEditor, sendToEditor, serveContent } from "./harness";

// Images shown in Edit below the line of their Markdown, loaded like those of the preview.

const png = readFileSync(resolve(__dirname, "../../images/editor.png"));

async function openPage(page: Page, text: string): Promise<void> {
  await openEditor(page, text);
  await serveContent(page, "guide/shot.png", png);
  await serveContent(page, "guide/gone.png");
  await sendToEditor(page, {
    type: "context",
    managed: true,
    page: { path: "guide/setup.md", resourceBase: contentRoot },
  });
}

test("shows a local image below its line and never a remote one", async ({ page }) => {
  await openPage(
    page,
    "# Setup\n\n![The dialog](shot.png)\n\n![Remote](https://example.org/x.png)\n\nEnd\n",
  );
  const images = page.locator(".cm-lq-images img");
  await expect(images).toHaveCount(1);
  await expect(images).toHaveAttribute("src", `${contentRoot}guide/shot.png`);
  await expect(images).toHaveAttribute("alt", "The dialog");
  await expect
    .poll(() =>
      images.evaluate((image) => (image as unknown as { naturalWidth: number }).naturalWidth),
    )
    .toBeGreaterThan(0);
  // The image follows the line of its Markdown.
  const line = page.locator(".cm-line", { hasText: "The dialog" });
  const lineBox = await line.boundingBox();
  const imageBox = await images.boundingBox();
  expect(imageBox?.y).toBeGreaterThanOrEqual((lineBox?.y ?? 0) + (lineBox?.height ?? 0) - 1);
});

test("shows the alt text of an image that does not load", async ({ page }) => {
  await openPage(page, "![Old diagram](gone.png)\n");
  await expect(page.locator(".cm-lq-images .cm-lq-image-missing")).toHaveText(" Old diagram");
  await expect(page.locator(".cm-lq-images img")).toHaveCount(0);
});

test("puts the cursor on the image's Markdown when the image is clicked", async ({ page }) => {
  await openPage(page, "Intro\n\n![The dialog](shot.png)\n");
  await page.locator(".cm-lq-images img").click();
  // The cursor is in the image's Markdown, which shows for editing, no longer muted.
  const source = page.locator(".cm-line", { hasText: "![The dialog](shot.png)" });
  await expect(source).toBeVisible();
  await expect(source.locator(".cm-lq-image-source")).toHaveCount(0);
  await page.locator(".cm-line").first().click();
  await expect(source.locator(".cm-lq-image-source")).toHaveCount(1);
});

test("shows no images in Source or for a page outside a content root", async ({ page }) => {
  await openPage(page, "![The dialog](shot.png)\n");
  await expect(page.locator(".cm-lq-images img")).toHaveCount(1);
  await page.getByRole("button", { name: labels.source, exact: true }).click();
  await expect(page.locator(".cm-lq-images")).toHaveCount(0);
  await page.getByRole("button", { name: labels.source, exact: true }).click();
  await expect(page.locator(".cm-lq-images img")).toHaveCount(1);

  await sendToEditor(page, { type: "context", managed: false });
  await expect(page.locator(".cm-lq-images")).toHaveCount(0);
});
