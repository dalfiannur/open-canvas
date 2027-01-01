/** Where a server answers on its own: its API, discovery, and OAuth callbacks. */
const SERVER_PATH_ROOTS = ['/api/', '/.well-known/', '/oauth/']

/**
 * Whether a page belongs to the server rather than the editor. The service worker leaves these to
 * the network and serves the editor everywhere else, offline too.
 */
export function servedByServer(path: string): boolean {
  return SERVER_PATH_ROOTS.some((root) => path.startsWith(root))
}
