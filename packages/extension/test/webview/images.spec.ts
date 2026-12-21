import { expect, test, type Page } from "@playwright/test";
import { hostText, openEditor, sendToEditor, sentMessages } from "./harness";

// Pasting and dropping images (#68). The host stores them; here it is simulated.

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The browser classes the test uses; the test project has no DOM types. */
interface BrowserGlobals {
  DataTransfer: new () => {
    items: { add(file: unknown): void };
    setData(type: string, data: string): void;
  };
  File: new (parts: unknown[], name: string, options: { type: string }) => unknown;
  ClipboardEvent: new (type: string, init: Record<string, unknown>) => unknown;
  DragEvent: new (type: string, init: Record<string, unknown>) => unknown;
}

/** Fires a paste or drop with files or a URI list at the end of the first line. */
async function transfer(
  page: Page,
  kind: "paste" | "drop",
  content: { files?: { name: string; type: string; size?: number }[]; uris?: string[] },
): Promise<void> {
  const line = page.locator(".cm-line").first();
  const box = await line.boundingBox();
  await line.evaluate(
    (element, { kind, content, png, point }) => {
      const { DataTransfer, File, ClipboardEvent, DragEvent } =
        globalThis as unknown as BrowserGlobals;
      const data = new DataTransfer();
      for (const file of content.files ?? []) {
        const bytes = new Uint8Array(Math.max(file.size ?? 0, png.length));
        bytes.set(png);
        data.items.add(new File([bytes], file.name, { type: file.type }));
      }
      if (content.uris) {
        data.setData("text/uri-list", content.uris.join("\r\n"));
      }
      const event =
        kind === "paste"
          ? new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
          : new DragEvent("drop", {
              dataTransfer: data,
              bubbles: true,
              cancelable: true,
              clientX: point.x,
              clientY: point.y,
            });
      (element as unknown as { dispatchEvent(event: unknown): boolean }).dispatchEvent(event);
    },
    {
      kind,
      content,
      png: PNG,
      point: {
        x: (box?.x ?? 0) + (box?.width ?? 0) - 1,
        y: (box?.y ?? 0) + (box?.height ?? 0) / 2,
      },
    },
  );
}

test("sends a pasted screenshot to the host and inserts its link", async ({ page }) => {
  await openEditor(page, "Intro\n");
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await transfer(page, "paste", { files: [{ name: "image.png", type: "image/png" }] });

  await expect.poll(async () => (await sentMessages(page, "insertImages")).length).toBe(1);
  const [message] = await sentMessages(page, "insertImages");
  expect(message?.tooLarge).toBe(0);
  expect(message?.files).toEqual([expect.objectContaining({ name: "image.png" })]);
  expect(await hostText(page)).toBe("Intro\n");

  await sendToEditor(page, {
    type: "insertImages",
    images: [{ alt: "Image description", destination: "intro-1.png" }],
  });
  // The alt text is selected: typing describes the image.
  await page.keyboard.type("The login dialog");
  await expect.poll(() => hostText(page)).toBe("Intro\n![The login dialog](intro-1.png)");
});

test("leaves out files that are too large and pastes text as before", async ({ page }) => {
  await openEditor(page, "Intro\n");
  await page.locator(".cm-content").click();
  await transfer(page, "paste", {
    files: [{ name: "huge.png", type: "image/png", size: 21 * 1024 * 1024 }],
  });
  await expect.poll(async () => (await sentMessages(page, "insertImages")).length).toBe(1);
  const [message] = await sentMessages(page, "insertImages");
  expect(message?.files).toEqual([]);
  expect(message?.tooLarge).toBe(1);

  // A file that is not an image is not taken.
  await transfer(page, "paste", { files: [{ name: "notes.txt", type: "text/plain" }] });
  expect(await sentMessages(page, "insertImages")).toHaveLength(1);
});

test("sends images dropped from the Explorer as URIs, at the drop point", async ({ page }) => {
  await openEditor(page, "Intro\n\nEnd\n");
  await transfer(page, "drop", { uris: ["file:///work/docs/guide/flow.png"] });

  await expect
    .poll(() => sentMessages(page, "dropUris"))
    .toEqual([{ type: "dropUris", uris: ["file:///work/docs/guide/flow.png"] }]);
  await sendToEditor(page, {
    type: "insertImages",
    images: [{ alt: "flow", destination: "guide/flow.png" }],
  });
  await expect.poll(() => hostText(page)).toBe("Intro![flow](guide/flow.png)\n\nEnd\n");

  // Other files dropped from the Explorer are not taken over.
  await transfer(page, "drop", { uris: ["file:///work/docs/notes.md"] });
  expect(await sentMessages(page, "dropUris")).toHaveLength(1);
});
