import { describe, expect, it } from "vitest";
import { readTabTitle } from "../../src/content-tab-syntax";

// How tabs are parsed is compared with the preview in parser-parity.test.ts.

describe("readTabTitle", () => {
  it("reads the title of every kind of tab marker", () => {
    expect(readTabTitle('=== "Linux"')).toBe("Linux");
    expect(readTabTitle('===+ "Two words" ')).toBe("Two words");
    expect(readTabTitle('===! "A"')).toBe("A");
    expect(readTabTitle('=== ""')).toBe("");
  });

  it("requires a quoted title, unlike the underline of a heading", () => {
    expect(readTabTitle("===")).toBeUndefined();
    expect(readTabTitle("=== Linux")).toBeUndefined();
  });
});
