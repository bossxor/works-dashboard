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
