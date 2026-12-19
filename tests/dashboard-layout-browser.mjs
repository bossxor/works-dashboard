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
    writeFile(join(fixture, 'src/main.tsx'), "import React from 'react'\nimport { createRoot } from 'react-dom/client'\nimport { Route } from './routes/index'\nimport './styles.css'\n\nconst synthetic = [\n  {id:1,name:'local-viewer',html_url:'https://invalid.example/repo-viewer',\n    description:'한글과 긴 프로젝트 이름을 포함한 로컬 이미지 뷰어',homepage:'https://invalid.example/viewer',has_pages:false,\n    pushed_at:'2026-12-18T16:00:00Z',version:'v1.1.0-with-a-rather-long-label',released_at:'2026-12-18T16:00:00Z',\n    assets:[\n      {name:'Viewer-portable-x64.exe',browser_download_url:'https://invalid.example/viewer-x64',size:1230000},\n      {name:'Viewer-portable-arm64.exe',browser_download_url:'https://invalid.example/viewer-arm64',size:1100000},\n      {name:'Viewer-Setup-x64.msi',browser_download_url:'https://invalid.example/viewer-msi',size:1400000},\n      {name:'Viewer-Setup-LTS.exe',browser_download_url:'https://invalid.example/viewer-lts',size:1400000},\n      {name:'Viewer-Setup-Stable.exe',browser_download_url:'https://invalid.example/viewer-stable',size:1400000}\n    ]},\n  {id:2,name:'local-android',html_url:'https://invalid.example/repo-android',description:'합성 안드로이드 프로젝트 긴 제목 가나다라마바',\n    homepage:null,has_pages:false,pushed_at:'2026-12-17T16:00:00Z',version:'v2.0',released_at:'2026-12-17T16:00:00Z',\n    assets:[{name:'sample.apk',browser_download_url:'https://invalid.example/apk',size:1240000}]},\n  {id:3,name:'local-web',html_url:'https://invalid.example/repo-web',description:'작업 자료 참고 웹앱',\n    homepage:'https://invalid.example/sample-web',has_pages:false,pushed_at:'2026-12-16T16:00:00Z',\n    version:null,released_at:null,assets:[]},\n]\ndocument.documentElement.classList.toggle('dark', localStorage.getItem('github-dashboard:theme') !== 'light')\nwindow.fetch = async input => {\n  const address = String(input)\n  if (address.endsWith('repos.json')) return Response.json(synthetic)\n  if (address.startsWith('https://api.github.com/users/')) return Response.json(synthetic)\n  return new Response(null,{status:404})\n}\ncreateRoot(document.getElementById('root')!).render(<Route.component/>)\n"),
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
} finally {
  await browser?.close()
  await server?.close()
  await rm(fixture,{recursive:true,force:true,maxRetries:3})
}
