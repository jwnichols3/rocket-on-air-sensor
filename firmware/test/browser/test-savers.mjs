// Browser tests for the panel's screensaver page (firmware/assets/savers.html), against a
// stand-in panel. The strings it posts are the ones test_saver.cpp feeds the real parser.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets')
let checks = 0, failures = 0, current = ''
const test = (name) => { current = name; console.log('- ' + name) }
const check = (cond, detail = '') => {
  checks++
  if (!cond) { failures++; console.log(`  FAIL  ${current}${detail ? '\n        ' + detail : ''}`) }
}

const rule = (on) => ({ on, clock: true, status: true, saver: 'village' })
const day = (mode) => ({ mode, start: '08:00', end: '17:00' })
const panel = {
  playing: true, preview: false, why: 'Playing: it is a holiday.', saver: 'village', problem: '',
  state: 'AVAILABLE', clock: '10:28 AM', date: 'Friday, December 25', server: '10.0.0.5:8484',
  night: ['20:00', '07:00'], catalog: true,
  savers: [{ id: 'village', name: 'Snowy village', theme: 'christmas' }, { id: 'lights', name: '<b>Lights</b>', theme: 'christmas' },
    { id: 'reef', name: 'Coral reef', theme: 'nature' }, { id: 'mine', name: 'My picture', theme: '' }],
  rules: [rule(true), rule(true), rule(false)],
  days: [0, 0, 0, 0, 0, 1, 1].map(day),
  holidays: [{ on: true, from: '12-24', to: '01-01', name: 'Christmas', saver: '' }],
}
const posts = []
let answer = { ok: true, note: 'Saved.' }
const server = createServer(async (req, res) => {
  const send = (type, body, code = 200) => { res.writeHead(code, { 'content-type': type }); res.end(body) }
  if (req.url === '/onair.css') return send('text/css', readFileSync(join(ASSETS, 'onair.css')))
  if (req.url === '/onair/savers') return send('text/html', readFileSync(join(ASSETS, 'savers.html')))
  if (req.url !== '/onair/savers.json') return send('text/plain', '', 404)
  if (req.method === 'POST') {
    let body = ''
    for await (const c of req) body += c
    posts.push({ size: body.length, ...Object.fromEntries(new URLSearchParams(body)) })
    return send('application/json', JSON.stringify(answer), answer.ok ? 200 : 400)
  }
  send('application/json', JSON.stringify(panel))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${server.address().port}/onair/savers`

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await page.waitForSelector('.hol')
  const save = async (part) => {
    const before = posts.length
    await page.click(`#save-${part}`)
    await page.waitForFunction((id) => document.getElementById(id).disabled, `save-${part}`)
    check(posts.length === before + 1)
    return posts.at(-1)
  }

  test('it says what is playing, and shows a control only when it does something')
  check(await page.textContent('#playing') === 'Snowy village')
  check((await page.textContent('#night')).includes('8:00 PM to 7:00 AM'))
  check(!await page.isVisible('#stop'), 'Stop preview is only for a preview')
  for (const part of ['rules', 'days', 'holidays']) check(await page.isDisabled(`#save-${part}`), `${part} is unchanged`)

  test('the menu is grouped by theme')
  const groups = await page.locator('#rules .card').first().locator('select optgroup')
    .evaluateAll((all) => all.map((g) => [g.label, ...Array.from(g.children, (o) => o.value)].join(' ')))
  check(groups.join(', ') === 'Christmas village lights, Nature reef, Other mine', groups.join(', '))
  check(await page.locator('.hol select').last().locator('> option').first().textContent() === 'Holiday choice above')

  test('a week of different hours')
  await page.click('[data-week="07:00-19:00"]')
  await page.locator('.day').nth(4).locator('input').nth(1).fill('12:00')
  await page.click('[data-end="0"]')
  await page.locator('.day').nth(6).locator('select').selectOption('2')
  check(!await page.locator('.day').nth(6).locator('.times').isVisible(), 'no hours on a day without any')
  const days = await save('days')
  check(days.days === '0.07:00.19:00,0.07:00.19:00,0.07:00.19:00,0.07:00.19:00,0.07:00.12:00,0.09:00.13:00,2.09:00.13:00', days.days)

  test('which screensaver plays, and what is on top of it')
  const first = page.locator('#rules .card').first()
  await first.locator('select').selectOption('lights')
  await first.getByLabel('Date and time').uncheck()
  await first.getByRole('button', { name: 'Preview' }).click()
  await page.waitForFunction(() => !document.getElementById('say').hidden)
  const preview = posts.at(-1)
  check(preview.action === 'preview' && preview.saver === 'lights' && preview.clock === '0' && preview.status === '1')
  const rules = await save('rules')
  check(rules.rules === '1.0.1.lights,1.1.1.village,0.1.1.village', rules.rules)

  test('holidays, with a name that would break the list')
  await page.click('#add')
  const added = page.locator('.hol').nth(1)
  await added.locator('input[type=text]').fill('St. Pat, etc')
  await added.locator('.md select').nth(0).selectOption('03')
  await added.locator('.md select').nth(1).selectOption('17')
  await added.locator('.md select').nth(2).selectOption('03')
  await added.locator('.md select').nth(3).selectOption('17')
  const holidays = await save('holidays')
  check(holidays.holidays === '1.12-24.01-01..Christmas,1.03-17.03-17..St  Pat  etc', holidays.holidays)
  for (let i = 0; i < 9; i++) await page.click('#add')
  check(await page.locator('.hol').count() <= 8)
  check((await page.textContent('#say')).includes('eight'))
  for (const box of await page.locator('.hol input[type=text]').all()) await box.fill('W'.repeat(24))
  check((await save('holidays')).size < 1024, 'the panel takes 1 kB in one post')

  test('a refusal is shown and the changes stay on the page')
  answer = { ok: false, note: 'work must end after it starts, on the same day' }
  await page.locator('.day').first().locator('input').first().fill('20:00')
  await page.click('#save-days')
  await page.waitForFunction(() => document.getElementById('say').className.includes('err'))
  check((await page.textContent('#say')).includes('work must end'))
  await page.waitForTimeout(1200)
  check(await page.locator('.day').first().locator('input').first().inputValue() === '20:00')
  check(!await page.isDisabled('#save-days'))

  test('names are text, never markup')
  check(await page.locator('#rules b').count() === 0)

  test('it fits a phone')
  const phone = await browser.newPage({ viewport: { width: 360, height: 800 } })
  await phone.goto(url)
  await phone.waitForSelector('.hol')
  const wide = await phone.evaluate(() => document.documentElement.scrollWidth)
  check(wide <= 360, `${wide} px wide`)
  const spill = await phone.evaluate(() => [...document.querySelectorAll('.card *')].filter((e) =>
    e.getClientRects().length && e.getBoundingClientRect().right > e.closest('.card').getBoundingClientRect().right).length)
  check(spill === 0, `${spill} controls stick out of their box`)
  await phone.screenshot({ path: process.env.SHOT || undefined, fullPage: true })
  check(errors.length === 0, errors.join('\n'))
} finally {
  await browser.close()
  server.close()
}
console.log(`\n${checks} checks, ${failures} failed`)
process.exit(failures === 0 ? 0 : 1)
