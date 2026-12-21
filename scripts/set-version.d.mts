// Types of set-version.mjs for its unit test.
export declare const ENGINE_VERSION_DOCUMENTS: readonly string[];
export declare function setManifestVersion<T extends { version: string }>(
  manifest: T,
  version: string,
): T;
export declare function setEngineVersion(text: string, version: string): string;
export declare function releaseChangelog(text: string, version: string, date: string): string;
