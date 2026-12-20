/**
 * Anything with a `dispose` method. Use it for lists of resources to release, as VS Code does for
 * `ExtensionContext.subscriptions`: `vscode.Disposable` is a class, and event emitters, views, and
 * our own services are not instances of it.
 */
export interface DisposableLike {
  dispose(): unknown;
}
