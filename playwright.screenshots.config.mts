import { defineConfig, devices } from "@playwright/test";

// Screenshots for the Marketplace page (packages/extension/README.md), taken from the built
// editor webview with the simulated host of the webview tests. `npm run screenshots` builds first.
export default defineConfig({
  testDir: "packages/extension/test/webview",
  testMatch: "**/*.screenshot.ts",
  forbidOnly: true,
  retries: 0,
  reporter: "list",
  timeout: 30_000,
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 840 },
    deviceScaleFactor: 1.5,
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
