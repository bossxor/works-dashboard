export function fetchRepoPages<T extends { id: number }>(
  basePath: string,
  readPage: (path: string) => Promise<T[] | null>,
): Promise<T[]>

export function fetchRepoSnapshot<T>(
  url: string,
  request: typeof fetch,
  signal?: AbortSignal,
): Promise<T[]>

export function withCatalogDeadline<T>(
  parent: AbortSignal,
  read: (signal: AbortSignal) => Promise<T>,
  timeoutMs?: number,
): Promise<T>
