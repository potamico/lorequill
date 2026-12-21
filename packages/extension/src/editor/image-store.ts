import { posix } from "node:path";
import * as vscode from "vscode";
import { LIMITS, type ImageFile, type ImageLink } from "@lorequill/editor";
import { realPathInside } from "@lorequill/markdown";
import type { Translate } from "../core/i18n";
import {
  altTextOf,
  imageDestination,
  imageDirectory,
  imageFileName,
  imageFormatOf,
  imageFormatOfName,
  imageStem,
  type ImageFormat,
} from "../core/images";
import { escapeLinkText } from "../core/links/link-items";
import { pathInside } from "../folders/uri-paths";

/** Where the images of a page go. */
export interface ImagePlace {
  /** The content root, or for a plain file its workspace folder or directory. */
  readonly root: vscode.Uri;
  /** The page, relative to `root`. */
  readonly pagePath: string;
  /** The profile's `content.images`, relative to `root`; without it, images go next to the page. */
  readonly images?: string;
}

/** Highest number tried for a free image file name. */
const MAX_NUMBER = 999;

/** What went wrong with some of the images of one paste or drop. */
interface Problems {
  tooLarge: number;
  unsupported: number;
  failed: number;
}

/**
 * Stores pasted and dropped images below the content root and returns their links (#68). An
 * image is never written over an existing file, nor through a symbolic link out of the root.
 */
export class ImageStore {
  constructor(private readonly translate: Translate) {}

  /** Stores pasted or dropped image files; `tooLarge` were already left out by the webview. */
  async store(
    place: ImagePlace,
    files: readonly ImageFile[],
    tooLarge: number,
  ): Promise<ImageLink[]> {
    const problems: Problems = { tooLarge, unsupported: 0, failed: 0 };
    const links: ImageLink[] = [];
    for (const file of files) {
      await this.add(place, file.data, file.name, links, problems);
    }
    this.report(problems);
    return links;
  }

  /**
   * Links images dropped from VS Code's Explorer: an image inside the root is linked where it is,
   * one outside is copied like a pasted image.
   */
  async link(place: ImagePlace, uris: readonly string[]): Promise<ImageLink[]> {
    const problems: Problems = { tooLarge: 0, unsupported: 0, failed: 0 };
    const links: ImageLink[] = [];
    for (const text of uris) {
      let uri: vscode.Uri;
      try {
        uri = vscode.Uri.parse(text, true);
      } catch {
        problems.unsupported++;
        continue;
      }
      const name = posix.basename(uri.path);
      if (uri.scheme !== place.root.scheme || imageFormatOfName(name) === undefined) {
        problems.unsupported++;
        continue;
      }
      const inside = await this.insideRoot(place.root, uri);
      if (inside !== undefined) {
        links.push(this.linkTo(place, inside, name));
        continue;
      }
      try {
        const { size } = await vscode.workspace.fs.stat(uri);
        if (size > LIMITS.maxImageBytes) {
          problems.tooLarge++;
          continue;
        }
        await this.add(place, await vscode.workspace.fs.readFile(uri), name, links, problems);
      } catch {
        problems.failed++;
      }
    }
    this.report(problems);
    return links;
  }

  private async add(
    place: ImagePlace,
    data: Uint8Array,
    name: string,
    links: ImageLink[],
    problems: Problems,
  ): Promise<void> {
    const format = imageFormatOf(data);
    if (format === undefined) {
      problems.unsupported++;
      return;
    }
    const path = await this.write(place, data, format).catch(() => undefined);
    if (path === undefined) {
      problems.failed++;
    } else {
      links.push(this.linkTo(place, path, name));
    }
  }

  /** Writes the image under the first free name and returns its path relative to the root. */
  private async write(
    place: ImagePlace,
    data: Uint8Array,
    format: ImageFormat,
  ): Promise<string | undefined> {
    const directory = imageDirectory(place.pagePath, place.images);
    const directoryUri =
      directory === "" ? place.root : vscode.Uri.joinPath(place.root, ...directory.split("/"));
    await vscode.workspace.fs.createDirectory(directoryUri);
    // The directory may be a symbolic link that leads out of the root.
    if ((await this.insideRoot(place.root, directoryUri)) === undefined) {
      return undefined;
    }
    const stem = imageStem(place.pagePath);
    for (let number = 1; number <= MAX_NUMBER; number++) {
      const fileName = imageFileName(stem, format, number);
      const target = vscode.Uri.joinPath(directoryUri, fileName);
      if (await exists(target)) {
        continue;
      }
      await vscode.workspace.fs.writeFile(target, data);
      return posix.join(directory, fileName);
    }
    return undefined;
  }

  private linkTo(place: ImagePlace, path: string, name: string): ImageLink {
    const alt = altTextOf(name) ?? this.translate("editor.image.altPlaceholder");
    return { alt: escapeLinkText(alt), destination: imageDestination(place.pagePath, path) };
  }

  /** The path of `uri` relative to `root` if it lies inside, also after symbolic links. */
  private async insideRoot(root: vscode.Uri, uri: vscode.Uri): Promise<string | undefined> {
    const path = pathInside(root, uri);
    if (path === undefined || root.scheme !== "file") {
      return path;
    }
    return (await realPathInside(root.fsPath, uri.fsPath)) === undefined ? undefined : path;
  }

  private report({ tooLarge, unsupported, failed }: Problems): void {
    if (tooLarge > 0) {
      void vscode.window.showWarningMessage(
        this.translate("editor.image.tooLarge", {
          limit: String(LIMITS.maxImageBytes / 1024 / 1024),
        }),
      );
    }
    if (unsupported > 0) {
      void vscode.window.showWarningMessage(this.translate("editor.image.unsupported"));
    }
    if (failed > 0) {
      void vscode.window.showWarningMessage(this.translate("editor.image.failed"));
    }
  }
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}
