import { defineConfig } from "vitest/config";

// Unit and fixture tests only. Tests that need a VS Code host live in
// packages/extension/test/integration and run through @vscode/test-electron.
export default defineConfig({
  test: {
    include: ["packages/*/test/unit/**/*.test.ts"],
    environment: "node",
    // `npm run test:coverage`: a report without a threshold. All sources are listed, also those
    // that no unit test loads.
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts"],
      exclude: ["**/generated/**", "**/*.d.ts"],
      reporter: ["text", "html"],
    },
  },
});
