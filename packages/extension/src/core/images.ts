import { posix } from "node:path";
import { relativeLinkPath } from "@lorequill/markdown";

/**
 * The image formats Insert Image stores, as file extensions. SVG is not among them: an SVG file
 * can carry scripts, and the published site serves it as a document of its own.
 */
export type ImageFormat = "png" | "jpg" | "gif" | "webp";

const EXTENSIONS: Readonly<Record<string, ImageFormat>> = {
  png: "png",
  jpg: "jpg",
  jpeg: "jpg",
  gif: "gif",
  webp: "webp",
};

/** The format of a file name such as `Diagram.PNG`, from its extension. */
export function imageFormatOfName(name: string): ImageFormat | undefined {
  const extension = posix.extname(name).slice(1).toLowerCase();
  return Object.hasOwn(EXTENSIONS, extension) ? EXTENSIONS[extension] : undefined;
}

const startsWith = (bytes: Uint8Array, prefix: readonly number[], offset = 0): boolean =>
  prefix.every((byte, index) => bytes[offset + index] === byte);

/**
 * The format of image data, from its first bytes: the name or the type that came with a pasted
 * file is not trusted, so a file never gets an extension that does not match its content.
 */
export function imageFormatOf(bytes: Uint8Array): ImageFormat | undefined {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "png";
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return "jpg";
  }
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) {
    return "gif";
  }
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return "webp";
  }
  return undefined;
}

/**
 * The directory of a page's images, relative to the content root (`""` for the root itself):
 * the profile's `content.images`, or else the page's own directory.
 */
export function imageDirectory(pagePath: string, images?: string): string {
  const directory = images ?? posix.dirname(pagePath);
  return directory === "." ? "" : directory;
}

/**
 * The start of the file names of a page's images: the page's file name without its extension,
 * with characters other than letters, digits, `_`, and `-` replaced by `-`.
 */
export function imageStem(pagePath: string): string {
  const name = posix.basename(pagePath, posix.extname(pagePath));
  const stem = name
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");
  return stem === "" ? "image" : stem;
}

/** The `number`th file name for an image of a page, such as `setup-2.png`. */
export function imageFileName(stem: string, format: ImageFormat, number: number): string {
  return `${stem}-${String(number)}.${format}`;
}

/**
 * The proposed alt text for an image file, from its name: `network-overview.png` gives
 * `network overview`. Names that say nothing, as browsers give to pasted screenshots, give
 * `undefined`, so the author is asked to describe the image.
 */
export function altTextOf(fileName: string): string | undefined {
  const text = posix
    .basename(fileName)
    // Also for a name that is only an extension, such as `.png`.
    .replace(/\.[^.]*$/, "")
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text === "" || /^(?:image|img|screenshot|clipboard|pasted|untitled)(?: \d+)?$/i.test(text)
    ? undefined
    : text;
}

/** The link destination from a page to an image, both relative to the content root. */
export function imageDestination(pagePath: string, imagePath: string): string {
  return relativeLinkPath(pagePath, imagePath);
}
