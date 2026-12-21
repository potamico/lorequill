import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { LIMITS, type ImageFile } from "../protocol";

/** What the editor does with pasted and dropped images (#68). */
export interface ImageInputEvents {
  /** Image files to store; `tooLarge` counts those left out for their size. */
  images(files: readonly ImageFile[], tooLarge: number): void;
  /** Files dropped from VS Code's Explorer, as URIs. */
  uris(uris: readonly string[]): void;
}

/** Image types a browser reports for files that Lorequill stores. The host checks the content. */
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/** File names that VS Code's Explorer drops as URIs and that Lorequill links or copies. */
const IMAGE_NAME = /\.(?:png|jpe?g|gif|webp)$/i;

function imageFiles(files: FileList | undefined | null): File[] {
  return [...(files ?? [])].filter((file) => IMAGE_TYPES.has(file.type));
}

async function readFiles(files: readonly File[], events: ImageInputEvents): Promise<void> {
  const small = files
    .filter((file) => file.size <= LIMITS.maxImageBytes)
    .slice(0, LIMITS.maxImages);
  const read = await Promise.all(
    small.map(async (file) => ({
      name: file.name.slice(0, LIMITS.maxFileName),
      data: new Uint8Array(await file.arrayBuffer()),
    })),
  );
  events.images(read, files.length - small.length);
}

/** The `file:` and other URIs of a `text/uri-list`, if all of them name images. */
function imageUris(transfer: DataTransfer): string[] {
  const uris = transfer
    .getData("text/uri-list")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
  return uris.length > 0 &&
    uris.length <= LIMITS.maxImages &&
    uris.every((uri) => IMAGE_NAME.test(uri))
    ? uris
    : [];
}

/**
 * Pasting an image, as a screenshot, or dropping image files hands them to the host, which stores
 * them and answers with the links. A drop first moves the cursor to the drop point. Other pastes
 * and drops are CodeMirror's own.
 */
export function imageInput(events: ImageInputEvents): Extension {
  return EditorView.domEventHandlers({
    paste(event) {
      const files = imageFiles(event.clipboardData?.files);
      if (files.length === 0) {
        return false;
      }
      event.preventDefault();
      void readFiles(files, events);
      return true;
    },
    drop(event, view) {
      const transfer = event.dataTransfer;
      if (!transfer) {
        return false;
      }
      const files = imageFiles(transfer.files);
      const uris = files.length === 0 ? imageUris(transfer) : [];
      if (files.length === 0 && uris.length === 0) {
        return false;
      }
      event.preventDefault();
      const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (position !== null) {
        view.dispatch({ selection: { anchor: position } });
      }
      view.focus();
      if (files.length > 0) {
        void readFiles(files, events);
      } else {
        events.uris(uris);
      }
      return true;
    },
  });
}
