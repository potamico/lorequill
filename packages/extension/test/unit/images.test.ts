import { describe, expect, it } from "vitest";
import {
  altTextOf,
  imageDestination,
  imageDirectory,
  imageFileName,
  imageFormatOf,
  imageFormatOfName,
  imageStem,
} from "../../src/core/images";

const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);

describe("image formats", () => {
  it("knows an image by its first bytes, not by its name", () => {
    expect(imageFormatOf(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("png");
    expect(imageFormatOf(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("jpg");
    expect(imageFormatOf(new TextEncoder().encode("GIF89a"))).toBe("gif");
    expect(imageFormatOf(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("webp");
    expect(imageFormatOf(new TextEncoder().encode("RIFF\0\0\0\0WAVEfmt "))).toBeUndefined();
    expect(
      imageFormatOf(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">')),
    ).toBeUndefined();
    expect(imageFormatOf(bytes())).toBeUndefined();
  });

  it("knows the supported extensions in any case", () => {
    expect(imageFormatOfName("Diagram.PNG")).toBe("png");
    expect(imageFormatOfName("photo.jpeg")).toBe("jpg");
    expect(imageFormatOfName("logo.svg")).toBeUndefined();
    expect(imageFormatOfName("constructor")).toBeUndefined();
    expect(imageFormatOfName("x.constructor")).toBeUndefined();
  });
});

describe("where an image goes", () => {
  it("goes next to its page unless the profile names a directory", () => {
    expect(imageDirectory("guide/setup.md")).toBe("guide");
    expect(imageDirectory("index.md")).toBe("");
    expect(imageDirectory("guide/setup.md", "assets/images")).toBe("assets/images");
    expect(imageDirectory("guide/setup.md", ".")).toBe("");
  });

  it("is named after its page with a number", () => {
    expect(imageFileName(imageStem("guide/setup.md"), "png", 1)).toBe("setup-1.png");
    expect(imageStem("guide/Erste Schritte (neu).md")).toBe("Erste-Schritte-neu");
    expect(imageStem("guide/Übersicht.md")).toBe("Übersicht");
    expect(imageStem("guide/...md")).toBe("image");
  });

  it("is linked relative to the page, with unsafe characters encoded", () => {
    expect(imageDestination("guide/setup.md", "guide/setup-1.png")).toBe("setup-1.png");
    expect(imageDestination("guide/setup.md", "assets/setup-1.png")).toBe("../assets/setup-1.png");
    expect(imageDestination("index.md", "Erste Schritte-1.png")).toBe("Erste%20Schritte-1.png");
  });
});

describe("alt text", () => {
  it("is proposed from a telling file name", () => {
    expect(altTextOf("network-overview.png")).toBe("network overview");
    expect(altTextOf("Login_Dialog.v2.jpg")).toBe("Login Dialog v2");
  });

  it("is not proposed from a name that says nothing", () => {
    expect(altTextOf("image.png")).toBeUndefined();
    expect(altTextOf("Screenshot 3.png")).toBeUndefined();
    expect(altTextOf(".png")).toBeUndefined();
    expect(altTextOf("")).toBeUndefined();
  });
});
