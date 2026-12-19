const PAGE_SIZE = 100

export async function fetchRepoPages(basePath, readPage) {
  const rows = new Map()
  const separator = basePath.includes('?') ? '&' : '?'
  for (let page = 1; page <= 1000; page += 1) {
    const result = await readPage(`${basePath}${separator}per_page=${PAGE_SIZE}&page=${page}`)
    if (!Array.isArray(result)) throw new Error('Invalid GitHub repository list response')
    for (const row of result) {
      if (row == null || typeof row.id !== 'number') throw new Error('Invalid GitHub repository entry')
      if (!rows.has(row.id)) rows.set(row.id, row)
    }
    if (result.length < PAGE_SIZE) return [...rows.values()]
  }
  throw new Error('GitHub repository pagination did not terminate')
}

export async function fetchRepoSnapshot(url, request, signal) {
  const res = await request(url, { cache: 'no-store', signal })
  if (!res.ok) throw new Error('앱 목록을 불러오지 못했습니다.')
  const snapshot = await res.json()
  if (!Array.isArray(snapshot)) throw new Error('앱 목록 형식이 올바르지 않습니다.')
  return snapshot
}

/** Bound the whole operation, including body parsing; clean up on unmount or success. */
export async function withCatalogDeadline(parent, read, timeoutMs = 8000) {
  if (parent.aborted) throw parent.reason
  const child = new AbortController()
  let timer
  let abort
  const cancelled = new Promise((_, reject) => {
    abort = () => {
      child.abort(parent.reason)
      reject(parent.reason)
    }
    parent.addEventListener('abort', abort, { once: true })
    timer = setTimeout(() => {
      const error = new Error('목록 확인 시간이 초과됐습니다.')
      child.abort(error)
      reject(error)
    }, timeoutMs)
  })
  try {
    return await Promise.race([read(child.signal), cancelled])
  } finally {
    clearTimeout(timer)
    parent.removeEventListener('abort', abort)
  }
}
