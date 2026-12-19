import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchRepoPages, fetchRepoSnapshot } from '../src/repo-catalog.mjs'

const entries = (start, count) => Array.from({ length: count }, (_, i) => ({ id: start + i }))

test('all repository pages are read and duplicates are not displayed', async () => {
  const urls = []
  const pages = [entries(1, 100), entries(100, 100), entries(200, 22)]
  const result = await fetchRepoPages('/mock?sort=full_name', async (url) => {
    urls.push(url)
    return pages.shift()
  })
  assert.deepEqual(urls, [1, 2, 3].map((page) => '/mock?sort=full_name&per_page=100&page=' + page))
  assert.deepEqual(result, entries(1, 221))
})

test('a failed later page rejects rather than publishing a partial snapshot', async () => {
  await assert.rejects(fetchRepoPages('/mock', async (path) => {
    if (path.endsWith('page=1')) return entries(1, 100)
    throw new Error('HTTP 503')
  }), /503/)
})

test('offline catalog snapshot can be retried and uses no stale cache', async () => {
  let calls = 0
  const controller = new AbortController()
  const request = async (url, options) => {
    assert.equal(url, '/mount/repos.json')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.signal, controller.signal)
    if (++calls === 1) throw new TypeError('offline')
    return { ok: true, json: async () => [{ id: 1 }] }
  }
  await assert.rejects(fetchRepoSnapshot('/mount/repos.json', request, controller.signal), /offline/)
  assert.deepEqual(await fetchRepoSnapshot('/mount/repos.json', request, controller.signal), [{ id: 1 }])
  assert.equal(calls, 2)
})
