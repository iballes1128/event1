// End-to-end: host page creates a test game, two bot links are opened, game runs to the end.
// Run with: npm run test:e2e  (starts emulators + static server)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const { chromium } = createRequire(import.meta.url)('playwright');

const SHOTS = process.env.SHOTS || '';
const BASE = 'http://127.0.0.1:8080';
const server = spawn('python3', ['-m', 'http.server', '8080', '--bind', '127.0.0.1'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));
let failed = false;
const fail = msg => { console.error('FAIL', msg); failed = true; };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
const watch = (page, label) => {
  page.on('console', m => { if (m.type() === 'error') errors.push(`${label}: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`${label} PAGEERR ${e.message}`));
};
try {
  const host = await ctx.newPage(); watch(host, 'host');
  await host.goto(`${BASE}/host.html?emu=1`);
  await host.click('text=테스트 게임 만들기');
  await host.waitForSelector('text=게임 시작', { timeout: 20000 });
  for (const [label, v] of [['턴 시간', 6], ['직업 고르기', 3], ['결과 보기', 2], ['총 턴 수', 3]]) {
    const input = host.locator('label.field', { hasText: label }).locator('input');
    await input.fill(String(v)); await input.press('Tab');
  }
  await host.waitForTimeout(500);
  if (SHOTS) await host.screenshot({ path: `${SHOTS}/h1-lobby.png`, fullPage: true });
  const duckLink = await host.locator('.link-col.duck a').first().getAttribute('href');
  const hamLink = await host.locator('.link-col.hamster a').first().getAttribute('href');
  const duck = await ctx.newPage(); watch(duck, 'duck');
  const ham = await ctx.newPage(); watch(ham, 'hamster');
  await duck.setViewportSize({ width: 390, height: 844 });
  await ham.setViewportSize({ width: 390, height: 844 });
  await duck.goto(duckLink); await ham.goto(hamLink);
  await duck.waitForSelector('.lobby', { timeout: 15000 });
  await host.click('text=게임 시작');
  await duck.waitForSelector('.jobs-pick', { timeout: 15000 });
  await host.waitForSelector('table.players', { timeout: 20000 });
  await duck.waitForSelector('.game', { timeout: 20000 });
  // privacy: duck page shows only duck members + visible enemies on its map
  const duckTeamTokens = await duck.locator('.token.duck').count();
  const otherOwn = await duck.locator('.token:not(.duck):not(.enemy)').count();
  if (duckTeamTokens !== 5) fail(`duck sees ${duckTeamTokens} own tokens`);
  if (otherOwn !== 0) fail('duck map shows non-duck tokens as own team');
  await duck.click('text=⏳ 대기');
  await duck.waitForSelector('.reserved.set', { timeout: 5000 });
  if (SHOTS) await host.screenshot({ path: `${SHOTS}/h2-running.png`, fullPage: true });
  await duck.waitForSelector('.ended', { timeout: 60000 });
  await host.waitForSelector('.ended', { timeout: 10000 });
  if (SHOTS) await host.screenshot({ path: `${SHOTS}/h3-ended.png`, fullPage: true });
  if (SHOTS) await duck.screenshot({ path: `${SHOTS}/p-ended.png`, fullPage: true });
  console.log('phase ended reached');
} catch (e) {
  fail(e.message);
}
const realErrors = errors.filter(e => !/favicon/.test(e));
if (realErrors.length) fail('console errors: ' + JSON.stringify(realErrors));
await browser.close();
server.kill();
console.log(failed ? 'SMOKE FAILED' : 'SMOKE PASSED');
process.exit(failed ? 1 : 0);
