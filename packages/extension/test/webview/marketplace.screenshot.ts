import { resolve } from "node:path";
import { test } from "@playwright/test";
import { openEditor, runCommand } from "./harness";

// The page editor in "Both" for the Marketplace page. The page is made up, like the demo.
const text = `---
title: Release checklist
tags: [process, release]
---

# Release checklist

Every release follows the same steps. Each team owns its part; the
[release principles](../architecture/principles.md) explain why.

!!! tip "Before you start"
    Make sure **CI passed** on \`main\` and the changelog is complete.

| Step         | Owner       | Done |
| :----------- | :---------- | :--: |
| Bump version | Maintainer  |  ✓   |
| Tag release  | Maintainer  |      |
| Announce     | Docs team   |      |

=== "Linux"
    \`\`\`shell
    npm ci && npm run package
    \`\`\`

=== "Windows"
    \`\`\`powershell
    npm ci; npm run package
    \`\`\`

??? note "Rollback"
    Publish a newer version; never delete one.
`;

// Colors of VS Code's default theme "Dark Modern" that the test page does not set.
const theme: Record<string, string> = {
  "textBlockQuote-border": "#616161",
  "textCodeBlock-background": "#2b2b2b",
  "textLink-foreground": "#4daafc",
  descriptionForeground: "#9d9d9d",
  "font-family": "system-ui, sans-serif",
};

test("page editor in Both", async ({ page }) => {
  await openEditor(page, text);
  await page.locator("body").evaluate((body, colors) => {
    const style = (body as unknown as { style: { setProperty(name: string, value: string): void } })
      .style;
    for (const [name, value] of Object.entries(colors)) {
      style.setProperty(`--vscode-${name}`, value);
    }
  }, theme);
  await runCommand(page, "viewBoth");
  // The cursor stays at the end, so every construct shows as rendered.
  await page.locator(".cm-content").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+End");
  await page.locator(".cm-scroller").evaluate((scroller) => {
    (scroller as unknown as { scrollTop: number }).scrollTop = 0;
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: resolve(__dirname, "../../images/editor.png") });
});
