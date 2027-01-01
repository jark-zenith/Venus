// Shared by the browser checks: a real browser with a steady clock, so a slow computer shows the same moments as a fast one.
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export async function visit({ out, job, allowed = 600, step = 32, viewport = { width: 640, height: 360 } }) {
  mkdirSync(out, { recursive: true }); const t0 = Date.now(), t = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`, results = [], problems = [], said = []
  const stop = setTimeout(() => { console.log('Out of time'); process.exit(1) }, allowed * 1000)
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), context = await browser.newContext({ viewport }), page = await context.newPage()
  page.on('pageerror', (e) => { problems.push(`error: ${e.message.slice(0, 400)}`); if (problems.length < 6) console.log('PAGE ERROR', (e.stack ?? e.message).slice(0, 600)) }); page.on('console', (m) => { if (m.type() === 'error') said.push(m.text().slice(0, 500)); if (/Content Security Policy|THREE\.WebGLProgram|WebGL.*(error|invalid)/i.test(m.text())) problems.push(m.text().slice(0, 400)) })
  await page.addInitScript((step) => {
    if (window.top !== window) return
    const raf = requestAnimationFrame.bind(window), real = performance.now.bind(performance); Object.assign(window, { __real: real, __fake: 0 }); performance.now = () => window.__fake || real()
    const tick = () => { if (window.__fake) window.__fake += step; raf(tick) }; raf(tick); window.requestAnimationFrame = (f) => raf((ts) => f(window.__fake || ts))
  }, step)
  const ok = (name, pass, more = '') => { results.push(!!pass); console.log(t(), pass ? 'PASS' : 'FAIL', name, more) }
  const phase = async (re, most = 240) => { for (let i = 0; i < most; i++) { const s = await page.evaluate(() => window.earth?.get().phase ?? '').catch(() => ''); if (re.test(s)) return true; if (s === 'error') break; await wait(500) } console.log('Never reached', String(re), await page.evaluate(() => `${window.earth?.get().phase} ${window.earth?.get().error} | ${document.body.innerText.slice(0, 200)}`).catch((e) => e.message), said.slice(0, 6)); return false }
  const frames = (n) => page.evaluate(async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)) }, n)
  const until = async (f, most = 300) => { for (let i = 0; i < most; i += 6) { if (await page.evaluate(f)) return true; await frames(6) } return false }
  const steady = () => page.evaluate(() => { window.__fake = window.__real() })
  const shot = (name) => page.screenshot({ path: `${out}/${job}-${name}.png`, timeout: 90000 }).catch((e) => console.log(e.message.slice(0, 90)))
  const done = async () => { clearTimeout(stop); for (const p of [...new Set(problems)].slice(0, 12)) console.log('PROBLEM', p); ok('no errors, shader faults or blocked content', problems.length === 0); const bad = results.filter((p) => !p).length; console.log(`${results.length - bad} of ${results.length} checks passed`); await Promise.race([browser.close(), wait(4000)]); process.exit(bad ? 1 : 0) }
  return { browser, context, page, ok, phase, frames, until, steady, shot, done, t, save: (name, data) => writeFileSync(`${out}/${name}`, data) }
}
