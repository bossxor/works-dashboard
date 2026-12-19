import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { createServer } from 'vite'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const project = process.cwd()
const fixture = await mkdtemp(join(tmpdir(), 'works-dashboard-viewports-'))
let server
let browser
try {
  await mkdir(join(fixture, 'src/routes'), { recursive: true })
  const dependencies = await realpath(resolve(project, 'node_modules'))
  await symlink(dependencies, join(fixture, 'node_modules'), 'junction')
  const actualRoute = await readFile(join(project, 'src/routes/index.tsx'), 'utf8')
  const fixtureRoute = actualRoute.replace("from '@tanstack/react-router'", "from './fixture-router'")
  assert.notEqual(actualRoute, fixtureRoute, 'mount only the public component, not the app account shell')
  await Promise.all([
    writeFile(join(fixture, 'package.json'), '{"name":"dashboard-local-fixture","private":true,"type":"module"}'),
    writeFile(join(fixture, 'index.html'), '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>'),
    writeFile(join(fixture, 'src/routes/index.tsx'), fixtureRoute),
    writeFile(join(fixture, 'src/routes/fixture-router.tsx'), "import React from 'react'\nexport const createFileRoute = (_path: string) => <T,>(route: T): T => route\nexport function Link({ to, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {\n  return <a href={to} {...props}>{children}</a>\n}\n"),
    writeFile(join(fixture, 'src/main.tsx'), "import React from 'react'\nimport { createRoot } from 'react-dom/client'\nimport { Route } from './routes/index'\nimport './styles.css'\n\nconst synthetic = [\n  {id:1,name:'local-viewer',html_url:'https://invalid.example/repo-viewer',\n    description:'한글과 긴 프로젝트 이름을 포함한 로컬 이미지 뷰어',homepage:'https://invalid.example/viewer',has_pages:false,\n    pushed_at:'2026-12-18T16:00:00Z',version:'v1.1.0-with-a-rather-long-label',released_at:'2026-12-18T16:00:00Z',\n    assets:[\n      {name:'Viewer-portable-x64.exe',browser_download_url:'https://invalid.example/viewer-x64',size:1230000},\n      {name:'Viewer-portable-arm64.exe',browser_download_url:'https://invalid.example/viewer-arm64',size:1100000},\n      {name:'Viewer-Setup-x64.msi',browser_download_url:'https://invalid.example/viewer-msi',size:1400000},\n      {name:'Viewer-Setup-LTS.exe',browser_download_url:'https://invalid.example/viewer-lts',size:1400000},\n      {name:'Viewer-Setup-Stable.exe',browser_download_url:'https://invalid.example/viewer-stable',size:1400000}\n    ]},\n  {id:2,name:'local-android',html_url:'https://invalid.example/repo-android',description:'합성 안드로이드 프로젝트 긴 제목 가나다라마바',\n    homepage:null,has_pages:false,pushed_at:'2026-12-17T16:00:00Z',version:'v2.0',released_at:'2026-12-17T16:00:00Z',\n    assets:[{name:'sample.apk',browser_download_url:'https://invalid.example/apk',size:1240000}]},\n  {id:3,name:'local-web',html_url:'https://invalid.example/repo-web',description:'작업 자료 참고 웹앱',\n    homepage:'https://invalid.example/sample-web',has_pages:false,pushed_at:'2026-12-16T16:00:00Z',\n    version:null,released_at:null,assets:[]},\n]\ndocument.documentElement.classList.toggle('dark', localStorage.getItem('github-dashboard:theme') !== 'light')\nwindow.fetch = async input => {\n  const address = String(input)\n  const fixture = new URLSearchParams(location.search).get('fixture')\n  const cachedPartial = fixture === 'cached-partial' && !window.dashboardRetry\n  const fallback = fixture && !cachedPartial && !window.dashboardRetry\n  if (window.dashboardBlock) {\n    if (address.startsWith('https://api.github.com/users/') || address.endsWith('repos.json')) { window.dashboardSawHold = true; return new Promise(resolve => { window.dashboardReleaseHold = () => resolve(new Response(null,{status:503})) }) }\n    return new Response(null,{status:503})\n  }\n  if (address.endsWith('repos.json')) return fallback ? new Response(null,{status:503}) : Response.json(synthetic)\n  if (address.startsWith('https://api.github.com/users/')) return fallback && fixture === 'both-fail' ? new Response(null,{status:503}) : Response.json(fixture === 'cached-partial' ? synthetic.map(r => ({...r,pushed_at:'2027-01-01T00:00:00Z'})) : synthetic)\n  if ((cachedPartial || fallback || window.dashboardRetry) && address.includes('/local-android/releases/latest')) return cachedPartial || (fallback && fixture === 'partial-release') ? new Response(null,{status:503}) : Response.json({assets:window.dashboardRetry && fixture === 'cached-partial' ? [{...synthetic[1].assets[0],browser_download_url:'https://invalid.example/recovered-apk'}] : synthetic[1].assets,tag_name:'v2.0',published_at:synthetic[1].released_at})\n  return new Response(null,{status:404})\n}\ncreateRoot(document.getElementById('root')!).render(<Route.component/>)\n"),
    readFile(join(project, 'src/repo-catalog.mjs')).then(data => writeFile(join(fixture, 'src/repo-catalog.mjs'), data)),
    readFile(join(project, 'src/styles.css')).then(data => writeFile(join(fixture, 'src/styles.css'), data)),
  ])
  server = await createServer({
    configFile:false,root:fixture,cacheDir:join(fixture,'.vite-cache'),plugins:[tailwindcss()],esbuild:{jsx:'automatic'},
    server:{host:'127.0.0.1',port:0,strictPort:true,fs:{allow:[fixture,dependencies]}}
  })
  await server.listen()
  const address = server.httpServer.address()
  const url = 'http://127.0.0.1:' + address.port
  browser = await chromium.launch(process.env.CHROMIUM_BIN
    ? {executablePath:process.env.CHROMIUM_BIN,args:['--no-sandbox','--disable-dev-shm-usage']}
    : {})
  for (const [width,height,textScale=100] of [[320,700],[390,844],[1440,900],[320,700,200],[256,700,200]]) {
    for (const theme of ['light','dark']) {
      const context = await browser.newContext({viewport:{width,height},colorScheme:theme})
      await context.route('**/*', r => r.request().url().startsWith(url + '/') ? r.continue() : r.abort())
      await context.addInitScript(theme => localStorage.setItem('github-dashboard:theme',theme),theme)
      const page = await context.newPage()
      await page.goto(url)
      await page.getByRole('heading',{name:'합성 안드로이드 프로젝트 긴 제목 가나다라마바'}).waitFor()
      if (textScale !== 100) await page.addStyleTag({content:`html {font-size: ${textScale}%}`})
      const tabs = page.getByRole('navigation',{name:'앱 유형'})
      const nav = await tabs.evaluate(el => {
        const bounds = el.getBoundingClientRect()
        const parse = color => color.match(/[\d.]+/g).slice(0,3).map(value => Number(value)/255)
        const lightness = rgb => rgb.map(c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4).reduce((v,c,i)=>v+c*[.2126,.7152,.0722][i],0)
        const bg = lightness(parse(getComputedStyle(el.closest('.min-h-screen')).backgroundColor))
        return [...el.querySelectorAll('button')].map(button => {
          const box = button.getBoundingClientRect()
          const count = button.querySelector('span')
          const fg = lightness(parse(getComputedStyle(button).color))
          return {
            platform:button.dataset.platform,
            visible:box.left>=bounds.left-1&&box.right<=bounds.right+1&&box.bottom<=bounds.bottom+1,
            contrast:(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05),
            countOpacity:Number(getComputedStyle(count).opacity),
          }
        })
      })
      assert.equal(nav.length,4)
      assert(nav.every(item=>item.visible), `all four filters fully visible at ${width}px ${textScale}% ${theme}: ${JSON.stringify(nav)}`)
      assert(nav.every(item=>item.contrast>=4.5&&item.countOpacity===1), `normal-sized filter text/count should meet 4.5:1 at ${theme}`)
      const pc = tabs.locator('button[data-platform="pc"]')
      await pc.focus()
      await page.keyboard.press('Enter')
      const actions = page.locator('main a[href*="viewer-"]')
      await actions.first().waitFor()
      assert.deepEqual(await actions.evaluateAll(elements=>elements.map(el=>[el.textContent.trim(),el.getAttribute('href')])),[
        ['포터블 · x64','https://invalid.example/viewer-x64'],
        ['포터블 · ARM64','https://invalid.example/viewer-arm64'],
        ['설치형 · x64','https://invalid.example/viewer-msi'],
        ['설치형 · Viewer-Setup-LTS.exe','https://invalid.example/viewer-lts'],
        ['설치형 · Viewer-Setup-Stable.exe','https://invalid.example/viewer-stable'],
      ])
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.platform),'all')
      await page.keyboard.press('Enter')
      assert.equal(await tabs.locator('button[data-platform="all"]').getAttribute('aria-pressed'),'true')
      await page.keyboard.press('Shift+Tab')
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.platform),'pc')
      await page.keyboard.press('Enter')
      assert.equal(await pc.getAttribute('aria-pressed'),'true')
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
      if (textScale === 200) {
        const bounds = await actions.evaluateAll(elements => elements.map(el => {
          const box = el.getBoundingClientRect()
          const range = document.createRange()
          range.selectNodeContents(el)
          return [el.textContent.trim(), box.left, box.right, Array.from(range.getClientRects(), r => [r.left,r.right])]
        }))
        assert(bounds.every(([,left,right,lines]) => left >= -1 && right <= width+1 &&
          lines.every(([l,r]) => l >= left-1 && r <= right+1)), `fully visible action labels: ${JSON.stringify(bounds)}`)
        for (let i = 0; i < bounds.length; i++) {
          await page.keyboard.press('Tab')
          if (i === 0) await page.keyboard.press('Tab') // last category before download links
          assert(await actions.nth(i).evaluate(el => document.activeElement === el), 'real Tab reaches next download')
          assert.equal(await page.evaluate(() => window.scrollX),0,'keyboard focus cannot pan the body')
        }
      }
      const toggle=page.getByRole('button',{name:'테마 전환'})
      await toggle.focus()
      await page.keyboard.press('Enter')
      await page.waitForFunction(dark=>document.documentElement.classList.contains('dark')===dark,theme==='light')
      assert.equal(await pc.getAttribute('aria-pressed'),'true','theme switch keeps selected category')
      console.log(`PASS ${width}px ${textScale}% ${theme}: all filters visible, contrast, distinct download names/URLs, keyboard return and theme switch`)
      await context.close()
    }
  }
  const context = await browser.newContext({ viewport:{width:320,height:700} })
  await context.route('**/*', r => r.request().url().startsWith(url + '/') ? r.continue() : r.abort())
  try {
    const page = await context.newPage()
    await page.goto(url + '/?fixture=missing-snapshot')
    const catalog = page.getByRole('heading',{name:'합성 안드로이드 프로젝트 긴 제목 가나다라마바'})
    const retry = page.getByRole('button',{name:'다시 시도'})
    await catalog.or(retry).waitFor({timeout:5000})
    assert.equal(await catalog.count(),1,'a missing static snapshot should still load from the available public catalog')
    assert.equal(await retry.count(),0,'a working live fallback is not an error screen')
    assert.equal(await page.locator('a[href="https://invalid.example/apk"]').count(),1)
    console.log('PASS 320px: failed snapshot falls back to available live release listing')
    await page.goto(url + '/?fixture=partial-release')
    const warning = page.getByText('일부 다운로드를 확인하지 못했습니다.', { exact: false })
    await page.locator('main[aria-busy="false"]').waitFor()
    assert.equal(await warning.count(),1,'fallback must distinguish unavailable releases from known empty')
    assert.equal(await page.getByText('Android 앱 목록이 비어 있습니다.').count(),0)
    await page.setViewportSize({width:256,height:700})
    await page.addStyleTag({content:'html {font-size:200%}'})
    await page.getByRole('button',{name:'전체 앱 보기'}).focus()
    await page.keyboard.press('Enter')
    await catalog.waitFor({timeout:3000})
    assert(await catalog.evaluate(el => {
      const box = el.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(el)
      return box.width >= 2 * parseFloat(getComputedStyle(el).fontSize) &&
        Array.from(range.getClientRects()).every(r => r.left >= box.left - 1 && r.right <= box.right + 1)
    }), 'Korean titles must have usable width and not clip at 256px and 200%')
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),256)
    await page.goto(url + '/?fixture=cached-partial')
    await catalog.waitFor()
    await warning.waitFor({timeout:3000})
    assert.equal(await page.locator('a[href="https://invalid.example/apk"]').count(),1,'keep cached download on refresh failure')
    await page.evaluate(() => { window.dashboardBlock = true })
    await page.getByRole('button',{name:'다운로드 다시 확인'}).click()
    await page.waitForFunction(() => window.dashboardSawHold)
    assert.equal(await page.locator('main').getAttribute('aria-busy'),'false','known catalog must stay usable during a stalled retry')
    assert.equal(await page.getByRole('button',{name:'다운로드 다시 확인'}).isDisabled(),true)
    assert.equal(await page.locator('a[href="https://invalid.example/apk"]').count(),1)
    await page.evaluate(() => window.dashboardReleaseHold())
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b=>b.textContent.includes('다운로드 다시 확인') && !b.disabled))
    assert.equal(await page.getByRole('alert').count(),0,'keep cached results instead of full-screen failure')
    assert.equal(await page.locator('a[href="https://invalid.example/apk"]').count(),1)
    await page.evaluate(() => { window.dashboardBlock = false; window.dashboardRetry = true })
    await page.getByRole('button',{name:'다운로드 다시 확인'}).click()
    await page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]') && !document.body.textContent.includes('일부 다운로드를 확인하지 못했습니다.'))
    await catalog.waitFor()
    assert.equal(await page.locator('a[href="https://invalid.example/recovered-apk"]').count(),1,'release is revalidated even if repository last-push was unchanged')
    await page.goto(url + '/?fixture=both-fail')
    await retry.waitFor()
    await page.evaluate(() => { window.dashboardRetry = true })
    await retry.focus()
    await page.keyboard.press('Enter')
    await catalog.waitFor()
    assert.equal(await retry.count(),0)
    assert.equal(await page.evaluate(() => document.activeElement.dataset.platform),'apk')
    console.log('PASS 320px: partial live releases are not false-empty; two failed sources recover with keyboard focus')
  } finally {
    await context.close()
  }
} finally {
  await browser?.close()
  await server?.close()
  await rm(fixture,{recursive:true,force:true,maxRetries:3})
}
