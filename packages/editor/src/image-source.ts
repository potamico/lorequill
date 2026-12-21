import { resolveLinkDestination } from "@lorequill/markdown/link-target";

/** Where the page lies, for its images. */
export interface ImageContext {
  /** POSIX path of the page relative to the content root; absent outside a content root. */
  readonly pagePath?: string;
  /** Webview URI of the content root, ending in `/`; absent if images cannot be loaded. */
  readonly resourceBase?: string;
}

/**
 * The webview URI of an image destination as written in the page, or `undefined` if the image
 * must not be loaded: it lies outside the content root, is remote, or the page has no content
 * root. Used by the preview and by the images shown in `Edit`.
 */
export function imageSource(context: ImageContext, src: string): string | undefined {
  if (context.pagePath === undefined || !context.resourceBase) {
    return undefined;
  }
  const destination = resolveLinkDestination(context.pagePath, src);
  return destination.kind === "path"
    ? context.resourceBase + destination.path.split("/").map(encodeURIComponent).join("/")
    : undefined;
}
