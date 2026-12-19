// Fetches repos + latest release assets at build time into public/repos.json,
// so visitors never hit the GitHub API rate limit.
import { writeFile } from 'node:fs/promises'

const OWNER = 'bossxor'
const HIDDEN_REPOS = new Set(['works-dashboard', 'birthday'])
const headers = process.env.GITHUB_TOKEN
  ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
  : {}

async function api(path, { allowNotFound = false } = {}) {
  const res = await fetch(`https://api.github.com${path}`, { headers })
  if (res.status === 404 && allowNotFound) return null
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status} for ${path}`)
  return res.json()
}

const repos = await api(`/users/${OWNER}/repos?per_page=100&sort=updated`)
if (!Array.isArray(repos)) throw new Error('Invalid GitHub repository list response')

const result = await Promise.all(
  repos
    .filter((r) => !r.archived && !HIDDEN_REPOS.has(r.name))
    .map(async (r) => {
      const release = await api(`/repos/${r.full_name}/releases/latest`, { allowNotFound: true })
      return {
        ...r,
        assets: release?.assets ?? [],
        version: release?.tag_name ?? null,
        released_at: release?.published_at ?? null,
      }
    }),
)

await writeFile('public/repos.json', JSON.stringify(result))
console.log(`repos.json: ${result.length} repos`)
