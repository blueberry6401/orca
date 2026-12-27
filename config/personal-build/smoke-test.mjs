// Personal build only: opens the built app hidden, on a throwaway profile with two empty projects, and checks what our commits add.
// Usage: smoke-test.mjs <Orca.app> <version the fork serves now> [screenshot.png]
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'

const [app, servedVersion, screenshot] = process.argv.slice(2)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(what, check, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(300)) {
    const value = await check()
    if (value) {
      return value
    }
  }
  throw new Error(`Never saw: ${what}`)
}

// Short path: the app's sockets live here.
const run = fs.mkdtempSync('/private/tmp/osm-')
const home = path.join(run, 'home')
const userData = path.join(run, 'ud')
const logFile = path.join(run, 'log')
const netLog = path.join(run, 'net.json')
for (const dir of ['.config', '.claude', '.codex', 't']) {
  fs.mkdirSync(path.join(home, dir), { recursive: true })
}
fs.mkdirSync(userData)
const projects = ['first-demo', 'second-demo'].map((name) => path.join(home, name))
for (const dir of projects) {
  const git = (...args) =>
    execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args])
  fs.mkdirSync(dir)
  git('init', '-q', '-b', 'main')
  git('commit', '-q', '--allow-empty', '-m', 'start')
}

const inherited = Object.entries(process.env).filter(
  ([key]) => !/^(ORCA_|CLAUDE|ANTHROPIC|ELECTRON_RUN|NODE_OPTIONS|ZDOTDIR|BASH_ENV|ENV$)/.test(key)
)
const log = fs.openSync(logFile, 'w')
const child = spawn(
  path.join(app, 'Contents/MacOS/Orca'),
  [
    '--password-store=basic',
    '--use-mock-keychain',
    '--remote-debugging-port=0',
    `--log-net-log=${netLog}`
  ],
  {
    detached: true,
    stdio: ['ignore', log, log],
    env: {
      ...Object.fromEntries(inherited),
      ORCA_BACKGROUND_LAUNCH: '1',
      ORCA_E2E_HEADLESS: '1',
      ORCA_E2E_USER_DATA_DIR: userData,
      ORCA_E2E_HOME_DIR: home,
      ORCA_DISABLE_MACOS_LOGIN_SHELL: '1',
      HOME: home,
      USERPROFILE: home,
      TMPDIR: path.join(home, 't'),
      CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
      CODEX_HOME: path.join(home, '.codex')
    }
  }
)

let browser
let failed = false
try {
  const port = await until('the debugging port', () => {
    const match = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(fs.readFileSync(logFile, 'utf8'))
    return match?.[1]
  })
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  const page = await until('the window', () =>
    browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().includes('/renderer/index.html'))
  )
  await page.waitForFunction(() => Boolean(window.api?.settings), null, { timeout: 30_000 })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  // Every setting the tree needs, spelled out: upstream changes what new profiles start with.
  const saved = await page.evaluate(async (dirs) => {
    const settings = await window.api.settings.set({
      experimentalUnifiedSidebar: false,
      experimentalNewWorktreeCardStyle: true,
      experimentalWorktreeCardV2: true,
      worktreeCardCompactTree: true,
      theme: 'light'
    })
    await window.api.ui.set({ groupBy: 'repo' })
    for (const dir of dirs) {
      await window.api.repos.add({ path: dir, kind: 'git' })
    }
    return settings.worktreeCardCompactTree
  }, projects)
  if (saved !== true) {
    throw new Error('The Compact tree setting is not saved')
  }
  await page.reload()
  // A project with one workspace is a single row only in Compact tree.
  await until('one Compact tree row per project', async () => {
    const rows = await page.locator('[class*="group/project-row"]').allInnerTexts()
    return projects.every((dir) => rows.some((text) => text.includes(path.basename(dir))))
  })
  await page.evaluate(() =>
    window.api.settings.set({
      experimentalUnifiedSidebar: true,
      unifiedSidebarView: { workspaces: false }
    })
  )
  await page.reload()
  // Only Compact tree leaves the fold arrow off a project without threads.
  await until('the thread list as a Compact tree', () =>
    page.evaluate(
      (names) => {
        const rows = [
          ...document.querySelectorAll('[data-unified-thread-list] [data-thread-list-row]')
        ]
        return names.every((name) =>
          rows.some(
            (row) =>
              row.textContent.includes(name) &&
              !row.querySelector('[data-thread-target][aria-expanded]')
          )
        )
      },
      projects.map((dir) => path.basename(dir))
    )
  )
  // What the app asks the network for, not its log lines: upstream rewords those.
  const releases = (repo) => `https://github.com/${repo}/releases/`
  const requests = () => (fs.existsSync(netLog) ? fs.readFileSync(netLog, 'utf8') : '')
  await until(
    `an update check against the fork (${servedVersion})`,
    () =>
      requests().includes(
        `${releases('blueberry6401/orca')}download/v${servedVersion}/latest-mac.yml`
      ),
    90_000
  )
  const update = await until('the result of the update check', async () => {
    const status = await page.evaluate(() => window.api.updater.getStatus())
    return !['idle', 'checking'].includes(status.state) && status
  })
  if (update.state !== 'not-available') {
    throw new Error(`The update check ended as ${JSON.stringify(update).slice(0, 300)}`)
  }
  const upstream = releases('stablyai/orca')
  if (['latest', 'download/v'].some((page) => requests().includes(upstream + page))) {
    throw new Error("The updater also reads upstream's releases")
  }
  if (errors.length > 0) {
    throw new Error(`Errors in the window: ${errors.slice(0, 3).join(' | ')}`)
  }
  if (screenshot) {
    await page.screenshot({ path: screenshot })
  }
  console.log('Smoke test passed')
} catch (error) {
  failed = true
  console.error(`Smoke test failed: ${error.message}`)
  console.error(fs.readFileSync(logFile, 'utf8').slice(-2000))
} finally {
  await browser?.close().catch(() => {})
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {}
  await wait(2000)
  // The terminal helper runs in its own process group; its command line names this folder.
  for (const signal of ['-TERM', '-KILL']) {
    try {
      execFileSync('pkill', [signal, '-f', run])
    } catch {}
    await wait(1000)
  }
  fs.rmSync(run, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
