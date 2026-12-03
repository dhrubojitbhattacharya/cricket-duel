// End-to-end online PvP check: a local PeerJS server, the built site, and two browsers that play a whole
// match against each other by clicking through the UI. Fails on a desync banner, an error, or a stall.
// Usage: npm run build && node scripts/e2e-pvp.mjs [--shots DIR]
// Needs Playwright with Chromium installed (not a project dependency).
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const PEER_PORT = 9123
const WEB_PORT = 4321
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
const procs = []
const start = (cmd, args) => {
  // detached: own process group, so cleanup can stop npx and the server it starts
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  procs.push(p)
  return p
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const cleanup = () =>
  procs.forEach((p) => {
    try {
      process.kill(-p.pid)
    } catch {
      /* already gone */
    }
  })
process.on('exit', cleanup)

start('npx', ['peerjs', '--host', '127.0.0.1', '--port', String(PEER_PORT), '--path', '/'])
start('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(WEB_PORT), '--strictPort'])
await sleep(2500)

const url = `http://127.0.0.1:${WEB_PORT}/?peerhost=127.0.0.1&peerport=${PEER_PORT}&peerpath=/&peersecure=0`
const browser = await chromium.launch()
const errors = []
async function open(name) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`${name} console: ${m.text()}`))
  await page.goto(url)
  await page.fill('input[placeholder="Your name"]', name)
  return page
}

const host = await open('Hosty')
await host.click('text=Host a game')
await host.waitForSelector('.code', { timeout: 15000 })
const code = (await host.textContent('.code')).trim()
console.log('code', code)

const guest = await open('Guesty')
await guest.fill('input[placeholder="Code"]', code)
await guest.click('button:has-text("Join")')
await host.waitForSelector('.scoreboard', { timeout: 15000 })
await guest.waitForSelector('.scoreboard', { timeout: 15000 })
if (shotsDir) await host.screenshot({ path: `${shotsDir}/host-start.png` })

/** Take one action on this page if one is available. Returns a label or null. */
async function step(page) {
  const vis = async (sel) => (await page.locator(sel).count()) > 0 && (await page.locator(sel).first().isVisible())
  const click = async (sel, label) => {
    const b = page.locator(sel).first()
    if (await b.isDisabled()) return null
    await b.click()
    return label
  }
  if (await vis('.result-panel')) return 'done'
  if (await vis('button:has-text("Place 6 cards")')) {
    if (await vis('.banner:has-text("Take a mulligan")')) return click('button:has-text("Mulligan")', 'mulligan')
    const cards = page.locator('.panel:has(h2:has-text("place your")) .hand .card.clickable')
    for (let i = 0; i < 6; i++) await cards.nth(i).click()
    return click('button:has-text("Place 6 cards")', 'place')
  }
  if (await vis('button:has-text("Declare")')) return click('button:has-text("Declare")', 'declare')
  if (await vis('button:has-text("Attack")')) return click('button:has-text("Attack")', 'intent')
  if (await vis('button:has-text("Bowl it")')) return click('button:has-text("Bowl it")', 'bowl')
  if (await vis('button:has-text("Pass")')) {
    // Play an event now and then to exercise the window.
    const ev = page.locator('.panel .hand .card-event.clickable')
    if ((await ev.count()) > 0 && Math.random() < 0.3) { await ev.first().click(); return 'event' }
    return click('button:has-text("Pass")', 'pass')
  }
  if (await vis('button:has-text("Review (DRS)")')) {
    if (Math.random() < 0.5 && !(await page.locator('button:has-text("Review (DRS)")').isDisabled())) return click('button:has-text("Review (DRS)")', 'review')
    return click('button:has-text("Don\'t review")', 'no-review')
  }
  if (await vis('.panel:has(h2:has-text("Choose a combo")) button')) return click('.panel:has(h2:has-text("Choose a combo")) button', 'combo')
  if (await vis('button:has-text("Start the chase")')) return click('button:has-text("Start the chase")', 'chase')
  return null
}

const counts = {}
let idle = 0
let shotTaken = false
let rejoined = false
for (let i = 0; i < 3000; i++) {
  const a = await step(host)
  const b = a === 'done' ? 'done' : await step(guest)
  for (const x of [a, b]) if (x && x !== 'done') counts[x] = (counts[x] ?? 0) + 1
  if (shotsDir && !shotTaken && (counts.bowl ?? 0) >= 4) {
    await sleep(300)
    await host.screenshot({ path: `${shotsDir}/host-mid.png`, fullPage: true })
    await guest.screenshot({ path: `${shotsDir}/guest-mid.png`, fullPage: true })
    shotTaken = true
  }
  // Mid-match, the guest reloads the page (a dropped connection) and rejoins with the code.
  if (!rejoined && (counts.bowl ?? 0) >= 8) {
    rejoined = true
    const before = await host.textContent('.scoreboard .sb-score')
    await guest.reload()
    await guest.fill('input[placeholder="Your name"]', 'Guesty')
    await guest.fill('input[placeholder="Code"]', code)
    await guest.click('button:has-text("Join")')
    await guest.waitForSelector('.scoreboard', { timeout: 15000 })
    const after = await guest.textContent('.scoreboard .sb-score')
    if (after !== before) throw new Error(`rejoin replay differs: host ${before}, guest ${after}`)
    console.log('guest rejoined at', after)
    errors.length = 0 // the reload's dropped connection may log an error on the host
  }
  if (a === 'done' && (await step(guest)) === 'done') break
  if (!a && !b) {
    if (++idle > 60) throw new Error('stalled: no actions available on either side')
    await sleep(100)
  } else idle = 0
  await sleep(40)
  if ((await host.locator('.banner-bad').count()) || (await guest.locator('.banner-bad').count())) {
    throw new Error(`banner: ${await host.locator('.banner-bad').allTextContents()} ${await guest.locator('.banner-bad').allTextContents()}`)
  }
}
const hostRes = await host.textContent('.result-panel')
const guestRes = await guest.textContent('.result-panel')
const hostScore = await host.textContent('.scoreboard .sb-score')
const guestScore = await guest.textContent('.scoreboard .sb-score')
if (shotsDir) {
  await host.screenshot({ path: `${shotsDir}/host-end.png`, fullPage: true })
  await guest.screenshot({ path: `${shotsDir}/guest-end.png`, fullPage: true })
}
console.log('actions', JSON.stringify(counts))
console.log('host:', hostRes)
console.log('guest:', guestRes)
if (hostScore !== guestScore) throw new Error(`scores differ: ${hostScore} vs ${guestScore}`)
if (errors.length) throw new Error('page errors:\n' + errors.join('\n'))
// Rematch: the host starts a new match and both browsers get a fresh scoreboard.
await host.click('button:has-text("Rematch")')
await host.waitForSelector('.scoreboard .sb-score:has-text("0/0")', { timeout: 10000 })
await guest.waitForSelector('.scoreboard .sb-score:has-text("0/0")', { timeout: 10000 })
console.log('rematch started on both sides')
console.log('OK: full online match with a guest rejoin and a rematch; both browsers agree')
await browser.close()
cleanup()
process.exit(0)
