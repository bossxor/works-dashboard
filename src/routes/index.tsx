import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { fetchRepoPages, fetchRepoSnapshot, withCatalogDeadline } from '../repo-catalog.mjs'
import { Github, Smartphone, Globe, Monitor, LayoutGrid, Sun, Moon } from 'lucide-react'

export const Route = createFileRoute('/')({
  component: Home,
})

const GITHUB_OWNER = 'bossxor'
const THEME_KEY = 'github-dashboard:theme'
const PC_EXTENSIONS = ['.exe', '.msi', '.zip']
const ICON_COLORS = [
  'bg-orange-500',
  'bg-sky-500',
  'bg-emerald-500',
  'bg-violet-500',
  'bg-rose-500',
  'bg-amber-500',
  'bg-teal-500',
  'bg-indigo-500',
]

interface GithubRepo {
  id: number
  name: string
  html_url: string
  description: string | null
  homepage: string | null
  has_pages: boolean
  pushed_at: string
  version: string | null
  released_at: string | null
}

interface ReleaseAsset {
  name: string
  browser_download_url: string
  size: number
}

interface App extends GithubRepo {
  apkAssets: ReleaseAsset[]
  pcAssets: ReleaseAsset[]
  webAppUrl: string | null
}

type Tab = 'apk' | 'web' | 'pc' | 'all'

type RawRepo = GithubRepo & { assets: ReleaseAsset[]; releaseUnchecked?: boolean }

interface GithubRelease {
  tag_name: string
  published_at: string
  assets: ReleaseAsset[]
}

async function githubApi<T>(path: string, signal: AbortSignal, allowNotFound = false): Promise<T | null> {
  const res = await fetch(`https://api.github.com${path}`, { signal })
  if (allowNotFound && res.status === 404) return null
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`)
  return res.json()
}

// Live check on visit: 1 request, plus a release request only for repos pushed since the build snapshot.
async function refreshRepos(snapshot: RawRepo[], signal: AbortSignal): Promise<{ repos: RawRepo[]; incomplete: boolean }> {
  const live = await fetchRepoPages<GithubRepo & { archived: boolean }>(
    `/users/${GITHUB_OWNER}/repos?sort=full_name&direction=asc`,
    (path) => githubApi<Array<GithubRepo & { archived: boolean }>>(path, signal),
  )
  let incomplete = false
  const repos = await Promise.all(
    live
      .filter((r) => !r.archived && r.name !== 'works-dashboard' && r.name !== 'birthday')
      .map(async (r) => {
        const old = snapshot.find((s) => s.id === r.id)
        if (old && !old.releaseUnchecked && old.pushed_at === r.pushed_at) {
          return { ...r, assets: old.assets, version: old.version, released_at: old.released_at }
        }
        try {
          const release = await githubApi<GithubRelease>(
            `/repos/${GITHUB_OWNER}/${r.name}/releases/latest`,
            signal,
            true,
          )
          return {
            ...r,
            assets: release?.assets ?? [],
            version: release?.tag_name ?? null,
            released_at: release?.published_at ?? null,
          }
        } catch {
          incomplete = true
          return {
            ...r,
            releaseUnchecked: true,
            assets: old?.assets ?? [],
            version: old?.version ?? null,
            released_at: old?.released_at ?? null,
          }
        }
      }),
  )
  return { repos, incomplete }
}

function toApps(repos: RawRepo[]): App[] {
  return [...repos]
    .sort((a, b) =>
      (b.released_at ?? b.pushed_at).localeCompare(a.released_at ?? a.pushed_at),
    )
    .map(({ assets, ...repo }) => ({
      ...repo,
      apkAssets: assets.filter((a) => hasExtension(a, ['.apk'])),
      pcAssets: assets.filter((a) => hasExtension(a, PC_EXTENSIONS)),
      webAppUrl:
        repo.homepage ||
        (repo.has_pages ? `https://${GITHUB_OWNER}.github.io/${repo.name}/` : null),
    }))
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function hasExtension(asset: ReleaseAsset, extensions: string[]) {
  const name = asset.name.toLowerCase()
  return extensions.some((ext) => name.endsWith(ext))
}

function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>('dark')

  useEffect(() => {
    setTheme(
      document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    )
  }, [])

  function toggleTheme() {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark'
      document.documentElement.classList.toggle('dark', next === 'dark')
      try {
        localStorage.setItem(THEME_KEY, next)
      } catch {
        // ignore storage errors (private mode, quota, etc.)
      }
      return next
    })
  }

  return { theme, toggleTheme }
}

function Home() {
  const [apps, setApps] = useState<App[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [incomplete, setIncomplete] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const lastCatalog = useRef<RawRepo[] | null>(null)
  const [tab, setTab] = useState<Tab>('apk')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const { theme, toggleTheme } = useTheme()
  const tabsRef = useRef<HTMLElement>(null)
  const resultsRef = useRef<HTMLElement>(null)
  const focusBeforeChange = useRef<Element | null>(null)

  useLayoutEffect(() => {
    const focused = focusBeforeChange.current
    focusBeforeChange.current = null
    // Recover only when a focused link or retry button actually disappeared.
    if (focused && !focused.isConnected && document.activeElement === document.body) {
      tabsRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus()
    }
  }, [apps, error])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let known = lastCatalog.current
    const accept = (rows: RawRepo[]) => {
      const nextApps = toApps(rows)
      const focused = document.activeElement
      if (resultsRef.current?.contains(focused)) focusBeforeChange.current = focused
      known = rows
      lastCatalog.current = rows
      setApps(nextApps)
      setLoading(false)
    }
    setLoading(known === null)
    setError(null)
    setRefreshing(true)
    if (known === null) setIncomplete(false)

    async function load() {
      let snapshotError: unknown
      // A retry starts from the last accepted catalog. Don't replace newer live
      // metadata with an older static file while a background request is stalled.
      if (known === null) {
        try {
          const rows = await withCatalogDeadline(signal, child =>
            fetchRepoSnapshot<RawRepo>(`${import.meta.env.BASE_URL}repos.json`, fetch, child))
          if (signal.aborted) return
          accept(rows)
        } catch (error) {
          snapshotError = error
          if (signal.aborted) return
        }
      }
      try {
        const live = await withCatalogDeadline(signal, child => refreshRepos(known ?? [], child))
        if (signal.aborted) return
        accept(live.repos)
        setIncomplete(live.incomplete)
      } catch (error) {
        if (signal.aborted) return
        if (known !== null) {
          setIncomplete(true)
        } else {
          const reason = snapshotError ?? error
          setError(reason instanceof Error ? reason.message : '앱 목록을 불러오지 못했습니다.')
        }
      } finally {
        if (!signal.aborted) {
          setRefreshing(false)
          setLoading(false)
        }
      }
    }
    void load()
    return () => controller.abort()
  }, [loadAttempt])

  const tabs = [
    { id: 'apk', label: 'Android 앱', icon: Smartphone, list: apps.filter((a) => a.apkAssets.length > 0) },
    { id: 'web', label: '웹앱', icon: Globe, list: apps.filter((a) => a.webAppUrl) },
    { id: 'pc', label: 'PC 툴', icon: Monitor, list: apps.filter((a) => a.pcAssets.length > 0) },
    { id: 'all', label: '전체', icon: LayoutGrid, list: apps },
  ] as const
  const current = tabs.find((t) => t.id === tab)!
  const hasOtherApps = tab !== 'all' && apps.length > 0
  const downloadsUnchecked = incomplete && (tab === 'apk' || tab === 'pc')

  function retrySnapshot(event: MouseEvent<HTMLButtonElement>) {
    if (document.activeElement === event.currentTarget) {
      focusBeforeChange.current = event.currentTarget
    }
    setLoadAttempt((attempt) => attempt + 1)
  }

  function showAllApps() {
    setTab('all')
    tabsRef.current?.querySelector<HTMLButtonElement>('button[data-platform="all"]')?.focus()
  }

  return (
    <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] dark:bg-[#0e0d10] dark:text-[#f5f5f7] transition-colors">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="[overflow-wrap:anywhere] text-3xl sm:text-4xl font-bold tracking-tight">
              {GITHUB_OWNER} Lab
            </h1>
            <p className="mt-2 text-base text-[#6e6e73] dark:text-[#a1a1a6]">
              직접 만든 앱들
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/admin"
              className="text-sm text-[#6e6e73] dark:text-[#a1a1a6] hover:text-[#1d1d1f] dark:hover:text-white px-2 py-1"
            >
              관리자
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="테마 전환"
              className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
            >
              {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
          </div>
        </header>

        <nav ref={tabsRef} aria-label="앱 유형" className="mt-8 grid grid-cols-2 gap-1 border-b border-black/10 dark:border-white/10 sm:flex">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              data-platform={t.id}
              aria-pressed={tab === t.id}
              className={`flex min-w-0 items-center justify-center gap-1.5 shrink-0 -mb-px border-b-2 px-2 py-2.5 font-semibold transition-colors sm:justify-start sm:px-3 ${
                tab === t.id
                  ? 'border-[#9a4d04] text-[#9a4d04] dark:border-[#f0a13b] dark:text-[#f0a13b]'
                  : 'border-transparent text-[#6e6e73] hover:text-[#1d1d1f] dark:text-[#a1a1a6] dark:hover:text-white'
              }`}
            >
              <t.icon className="w-4 h-4" />
              {t.label}
              {!loading && <span>{t.list.length}</span>}
            </button>
          ))}
        </nav>

        <main ref={resultsRef} className="mt-6" aria-busy={loading}>
          {loading && (
            <div aria-hidden="true" className="h-96 rounded-2xl bg-white dark:bg-[#1c1c1e] animate-pulse" />
          )}

          {error && (
            <div className="rounded-2xl bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 px-5 py-4">
              <p role="alert">{error}</p>
              <button
                type="button"
                className="mt-2 rounded-md px-3 py-2 font-semibold underline focus-visible:outline"
                onClick={retrySnapshot}
              >
                다시 시도
              </button>
            </div>
          )}

          {!loading && !error && incomplete && (
            <div className="mb-3 rounded-lg bg-white dark:bg-[#1c1c1e] px-3 py-2 text-sm">
              <p role="status">일부 다운로드를 확인하지 못했습니다. 전체에서 저장소를 볼 수 있습니다.</p>
              <button type="button" disabled={refreshing} onClick={retrySnapshot} className="mt-1 rounded-md px-3 py-2 font-semibold underline focus-visible:outline">
                다운로드 다시 확인
              </button>
            </div>
          )}

          {!loading && !error && current.list.length === 0 && (
            <div className="py-16 text-center text-[#6e6e73] dark:text-[#a1a1a6]">
              <p role="status">
                {downloadsUnchecked ? '지금 확인된 다운로드가 없습니다.' : hasOtherApps ? `${current.label} 목록이 비어 있습니다.` : '아직 등록된 앱이 없습니다.'}
              </p>
              {hasOtherApps && (
                <button
                  type="button"
                  onClick={showAllApps}
                  className="mt-2 rounded-md px-3 py-2 font-semibold underline focus-visible:outline"
                >
                  전체 앱 보기
                </button>
              )}
            </div>
          )}

          {current.list.length > 0 && (
            <div className="rounded-2xl bg-white dark:bg-[#1c1c1e] divide-y divide-black/5 dark:divide-white/10 overflow-hidden">
              {current.list.map((app) => (
                <AppRow key={app.id} app={app} tab={tab} />
              ))}
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

const pillClass =
  'max-w-full min-w-0 rounded-full px-3 py-1.5 text-sm font-bold [overflow-wrap:anywhere] transition-opacity hover:opacity-90 sm:px-5'
const primaryPill = `${pillClass} bg-[#b45f06] text-white dark:bg-[#f0a13b] dark:text-[#1d1d1f]`
const secondaryPill = `${pillClass} bg-black/5 text-[#9a4d04] dark:bg-white/10 dark:text-[#f0a13b]`

function pcLabel(fileName: string) {
  if (/setup|install/i.test(fileName)) return '설치형'
  const ext = fileName.split('.').pop()!.toLowerCase()
  return ext === 'exe' ? '포터블' : ext.toUpperCase()
}

function pcArchitecture(fileName: string) {
  const part = fileName.match(/(?:^|[._ -])(arm64|aarch64|x64|amd64|x86|win32)(?=$|[._ -])/i)?.[1].toLowerCase()
  if (part === 'arm64' || part === 'aarch64') return 'ARM64'
  if (part === 'x64' || part === 'amd64') return 'x64'
  if (part === 'x86' || part === 'win32') return 'x86'
  return null
}

function pcLabels(assets: ReleaseAsset[]) {
  if (assets.length === 1) return ['받기']
  const entries = assets.map((asset) => ({
    kind: pcLabel(asset.name),
    architecture: pcArchitecture(asset.name),
    fileName: asset.name,
  }))
  return entries.map((entry) => {
    const siblings = entries.filter(({ kind }) => kind === entry.kind)
    if (siblings.length === 1) return entry.kind
    const hasUniqueArchitecture = entry.architecture &&
      siblings.filter(({ architecture }) => architecture === entry.architecture).length === 1
    return `${entry.kind} · ${hasUniqueArchitecture ? entry.architecture : entry.fileName}`
  })
}

function AppRow({ app, tab }: { app: App; tab: Tab }) {
  const apk = tab === 'apk' || tab === 'all' ? app.apkAssets[0] : undefined
  const pcAssets = tab === 'pc' || tab === 'all' ? app.pcAssets : []
  const pcActionLabels = pcLabels(pcAssets)
  const webAppUrl = tab === 'web' || tab === 'all' ? app.webAppUrl : null
  const subtitle = {
    apk: () => `Android · ${formatBytes(app.apkAssets[0].size)}`,
    pc: () => `PC · ${formatBytes(app.pcAssets[0].size)}`,
    web: () => '웹앱',
    all: () =>
      [app.apkAssets[0] && 'Android', app.pcAssets[0] && 'PC', app.webAppUrl && '웹']
        .filter(Boolean)
        .join(' · ') || app.name,
  }[tab]()
  const title = app.description || app.name
  const updated = new Date(app.released_at ?? app.pushed_at).toLocaleString(
    'ko-KR',
    {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    },
  )

  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 sm:items-center">
      <div
        aria-hidden="true"
        className={`w-12 h-12 shrink-0 rounded-2xl ${ICON_COLORS[app.id % ICON_COLORS.length]} flex items-center justify-center text-xl font-bold text-white`}
      >
        {title.replace(/^[^\p{L}\p{N}]+/u, '').charAt(0).toUpperCase()}
      </div>
      <div className="min-w-0 flex-[1_1_min(100%,10rem)]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <h2 className="min-w-0 font-semibold [overflow-wrap:anywhere]">{title}</h2>
          {app.version && (
            <span className="max-w-full rounded-md bg-black/5 [overflow-wrap:anywhere] dark:bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-[#6e6e73] dark:text-[#a1a1a6]">
              {app.version}
            </span>
          )}
        </div>
        <p className="text-xs text-[#6e6e73] dark:text-[#a1a1a6] [overflow-wrap:anywhere]">
          {subtitle} · {updated} 업데이트
        </p>
      </div>
      <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:max-w-[50%] sm:justify-end">
        {apk && (
          <a href={apk.browser_download_url} className={primaryPill} aria-label={`${title} Android 앱 받기`}>
            받기
          </a>
        )}
        {pcAssets.map((asset, i) => (
          <a
            key={asset.browser_download_url}
            href={asset.browser_download_url}
            aria-label={`${title} ${asset.name} 받기`}
            title={`${asset.name} (${formatBytes(asset.size)})`}
            className={primaryPill}
          >
            {pcActionLabels[i]}
          </a>
        ))}
        {webAppUrl && (
          <a
            href={webAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={tab === 'web' ? primaryPill : secondaryPill}
            aria-label={`${title} 웹앱 열기`}
          >
            열기
          </a>
        )}
        <a
          href={app.html_url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${title} GitHub에서 보기`}
          title="GitHub에서 보기"
          className="shrink-0 p-1.5 rounded-full text-[#6e6e73] hover:bg-black/5 dark:text-[#a1a1a6] dark:hover:bg-white/10"
        >
          <Github className="w-5 h-5" />
        </a>
      </div>
    </div>
  )
}
