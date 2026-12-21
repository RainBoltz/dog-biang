// 驗收測試：用無頭瀏覽器開建置好的遊戲，照驗收清單一項一項檢查。
//
//   npm run build && npm test
//
// 需要一個 Chromium：
//   - 已經有 Chrome／Chromium：CHROME_PATH=/path/to/chrome npm test
//   - 沒有：npx playwright-core install chromium
//
// 麥克風的部分在 tests/detector.mjs（不需要瀏覽器）。
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('找不到 dist/，請先執行 npm run build');
  process.exit(1);
}

// ── 靜態伺服器 ───────────────────────────────────────────

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.otf': 'font/otf',
};
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(DIST, url.endsWith('/') ? url + 'index.html' : url);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ── 測試工具 ─────────────────────────────────────────────

let failed = 0;
let passed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? '  — ' + detail : ''}`);
  if (ok) passed++;
  else failed++;
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

/** 開一頁遊戲。overrides 會蓋掉 params.json 裡的值。 */
async function open(query = '', overrides = {}) {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('requestfailed', (r) => errors.push('request failed: ' + r.url()));
  const glbs = [];
  page.on('request', (q) => {
    if (q.url().endsWith('.glb')) glbs.push(q.url().split('/').pop());
  });
  page.glbs = glbs;
  await page.route('**/params.json', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), ...overrides } });
  });
  await page.goto(BASE + query, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__game && !document.getElementById('btnNoMic').disabled, null, {
    timeout: 90000,
  });
  page.errors = errors;
  return page;
}

/** 按「不用麥克風」開始，停住時鐘，裝上測試用的小函式。 */
async function start(page) {
  await page.click('#btnNoMic');
  await page.waitForFunction(() => window.__game.phase === 'play');
  await page.evaluate(() => {
    const g = window.__game;
    g.pause(true);
    const T = (window.T = {});
    /** 狗身邊一個站得住的位置。blocked＝要不要隔著牆。 */
    T.spotNear = (d, dist, blocked = false) => {
      for (let k = 0; k < 72; k++) {
        const a = d.facing + 0.3 + (k * Math.PI * 2) / 72;
        const x = d.pos.x + Math.sin(a) * dist;
        const z = d.pos.z + Math.cos(a) * dist;
        if (Math.abs(x) > 15 || Math.abs(z) > 15) continue;
        const probe = { x, y: 0, z };
        g.world.resolve(probe, 0.3);
        if (Math.hypot(probe.x - x, probe.z - z) > 1e-6) continue;
        if (g.world.blocked(x, z, d.pos.x, d.pos.z, 1.2) === blocked) return { x, z };
      }
      return null;
    };
    /** 站在 p 看著狗。 */
    T.face = (p, d) => {
      const dist = Math.hypot(d.pos.x - p.x, d.pos.z - p.z);
      const pitch = -Math.atan2(1.6 - (0.45 + d.lift), dist);
      g.setView(p.x, p.z, Math.atan2(-(d.pos.x - p.x), -(d.pos.z - p.z)), pitch);
    };
    /** 走到狗旁邊看著牠。 */
    T.approach = (d, dist = 2.5) => {
      // 狗在很窄的地方時（廁所、牆角），這個距離可能沒有站得住又看得到牠的位置：換幾個距離再試
      for (const r of [dist, dist * 0.75, dist * 0.55, dist * 1.3, dist * 1.6]) {
        const p = T.spotNear(d, r);
        if (p) {
          T.face(p, d);
          return true;
        }
      }
      throw new Error(`找不到可以站著看 ${d.activity} 狗的位置`);
    };
    T.ko = () => g.dogObjs.filter((d) => d.state === 'ko').length;
    /** 像玩家一樣走路：每步 5 cm，會被牆和家具擋住。回傳最後的位置。 */
    T.walk = (x, z, dx, dz, dist) => {
      const p = { x, y: 0, z };
      for (let s = 0; s < dist; s += 0.05) {
        p.x += dx * 0.05;
        p.z += dz * 0.05;
        g.world.resolve(p, 0.3);
      }
      return { x: +p.x.toFixed(2), z: +p.z.toFixed(2) };
    };
  });
}

/** 重新開一局，等狗都換上美術模型並進入活動循環。 */
async function newRound(page, art = true) {
  await page.evaluate(() => window.__game.startRound());
  if (art) await page.waitForFunction(() => window.__game.dogObjs.every((d) => d.hasArt));
  await page.evaluate(() => window.__game.advance(2.5));
}

// ── 1. 載入與開局 ────────────────────────────────────────

console.log('載入與開局');
{
  const page = await open();
  await start(page);
  await newRound(page);
  const s = await page.evaluate(() => {
    const g = window.__game;
    return {
      colliders: window.__artColliders.length,
      blockWorldHidden: !g.world.group.visible,
      artScene: !!g.world.scene.getObjectByName('artScene'),
      dogs: g.dogObjs.length,
      fakers: g.dogObjs.filter((d) => d.faker).length,
      art: g.dogObjs.every((d) => d.hasArt),
      clips: window.__artClips().map((c) => c.clip),
      time: document.getElementById('time').textContent,
      ko: document.getElementById('ko').textContent,
    };
  });
  check('不加參數就是美術場景，方塊場景藏起來', s.artScene && s.blockWorldHidden);
  check('碰撞盒 53 個', s.colliders === 53, `${s.colliders} 個`);
  check('一局 8 隻狗，2 隻會裝昏迷', s.dogs === 8 && s.fakers === 2, `${s.dogs} 隻／${s.fakers} 隻`);
  check('每隻狗都換上美術模型，正在做自己的活動', s.art && s.clips.every((c) => c && c !== 'walk'), s.clips.join(','));
  check('HUD 顯示時間和昏迷數', /^2:5\d$/.test(s.time) && s.ko === '昏迷 0/8', `${s.time}／${s.ko}`);

  // 抽活動點
  const rounds = await page.evaluate(() => {
    const g = window.__game;
    const out = [];
    for (let i = 0; i < 40; i++) {
      g.startRound();
      const kinds = g.dogObjs.map((d) => d.activity);
      const count = {};
      for (const k of kinds) count[k] = (count[k] || 0) + 1;
      out.push({
        n: kinds.length,
        fakers: g.dogObjs.filter((d) => d.faker).length,
        maxSame: Math.max(...Object.values(count)),
        showcase: ['sun', 'music', 'peek'].every((k) => kinds.includes(k)),
        spots: new Set(g.dogObjs.map((d) => d.spot)).size,
      });
    }
    return out;
  });
  check('每局都是 8 隻、2 隻裝昏迷、活動點不重複', rounds.every((r) => r.n === 8 && r.fakers === 2 && r.spots === 8));
  check('同一種角色最多 2 隻', rounds.every((r) => r.maxSame <= 2), `最多 ${Math.max(...rounds.map((r) => r.maxSame))} 隻`);
  check('預設是隨機抽，不保證曬太陽、聽音樂、躲貓貓都出現', rounds.some((r) => !r.showcase));
  check('沒有載入錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

// ── 2. 開槍、命中、計分 ──────────────────────────────────

console.log('開槍、命中、計分');
{
  const page = await open();
  await start(page);
  await newRound(page);

  // 冷卻與空喊
  let r = await page.evaluate(() => {
    const g = window.__game;
    g.setView(0, 13, 0, 1.2); // 看天空
    g.fire();
    g.fire();
    const a = g.shouts;
    g.advance(0.3);
    g.fire();
    const b = g.shouts;
    g.advance(0.35);
    g.fire();
    return { a, b, c: g.shouts, misses: g.misses, score: g.score };
  });
  check('冷卻 0.6 秒內不重複開槍', r.a === 1 && r.b === 1 && r.c === 2, `開槍次數 ${r.a}/${r.b}/${r.c}`);
  check('空喊扣分，但分數不低於 0', r.misses === 2 && r.score === 0, `空喊 ${r.misses} 次，${r.score} 分`);

  // 隔牆、背對、太遠
  r = await page.evaluate(() => {
    const g = window.__game;
    const out = {};
    const idle = () => g.dogObjs.filter((d) => d.state === 'idle');
    // 隔牆：找一隻牆後面的狗
    for (const d of idle()) {
      const p = T.spotNear(d, 3, true);
      if (!p) continue;
      T.face(p, d);
      g.advance(0.7);
      g.fire();
      out.wall = d.isDown;
      break;
    }
    // 背對
    for (const d of idle()) {
      const p = T.spotNear(d, 2.5);
      if (!p) continue;
      T.face(p, d);
      const v = g.player;
      g.setView(v.x, v.z, v.yaw + Math.PI, 0);
      g.advance(0.7);
      g.fire();
      out.behind = d.isDown;
      break;
    }
    // 超過 12 m
    for (const d of idle()) {
      const p = T.spotNear(d, 12.6);
      if (!p) continue;
      T.face(p, d);
      g.advance(0.7);
      g.fire();
      out.far = d.isDown;
      const q = T.spotNear(d, 11.4);
      if (q) {
        T.face(q, d);
        g.advance(0.7);
        g.fire();
        out.near = d.isDown;
      }
      break;
    }
    return out;
  });
  check('隔著牆打不中', r.wall === false);
  check('背對著狗（不在畫面內）打不中', r.behind === false);
  check('超過 12 m 打不中', r.far === false);
  if (r.near !== undefined) check('12 m 內就打得中', r.near === true);

  // 真昏迷、裝昏迷
  await newRound(page);
  r = await page.evaluate(() => {
    const g = window.__game;
    const out = {};
    const real = g.dogObjs.find((d) => !d.faker);
    T.approach(real, 2.2);
    g.fire();
    out.real = real.state;
    out.koAfterReal = T.ko();
    out.scoreAfterReal = g.score;
    g.advance(0.02);
    out.hud = document.getElementById('ko').textContent;
    out.again = real.hit();

    // 裝昏迷的狗：先確定牠還在原地做自己的事
    const faker = g.dogObjs.find((d) => d.faker && d.state === 'idle');
    g.advance(8); // 等被嚇到的狗安定下來
    T.approach(faker, 2.2);
    const missBefore = g.misses;
    g.fire();
    out.fake1 = faker.state;
    out.fakeNoMiss = g.misses === missBefore;
    // 玩家站在旁邊看著：牠不會爬走，但會偷看
    let peeked = false;
    let looked = false;
    for (let t = 0; t < 8; t += 0.1) {
      g.advance(0.1);
      T.face(g.player, faker);
      if (faker.peeking > 0) peeked = true;
      if (window.__artClips().find((c) => c.id === faker.id).looking) looked = true;
    }
    out.stayed = faker.state;
    out.peeked = peeked && looked;
    const missBefore2 = g.misses;
    g.fire();
    out.fake2 = faker.state;
    out.fake2NoMiss = g.misses === missBefore2;
    out.fooled = faker.fooledOnce;
    return out;
  });
  check('喊中的狗真昏迷，+100 分', r.real === 'ko' && r.koAfterReal >= 1 && r.scoreAfterReal === r.koAfterReal * 100, `${r.scoreAfterReal} 分`);
  check('HUD 的昏迷數跟著更新', /^昏迷 [1-8]\/8$/.test(r.hud), r.hud);
  check('已經真昏迷的狗再被喊到沒有作用', r.again === 'none');
  check('會裝昏迷的狗第一次只是裝的，不算昏迷也不算空喊', r.fake1 === 'fake' && r.fakeNoMiss);
  check('玩家看著牠時不會爬走，但會睜眼偷看', r.stayed === 'fake' && r.peeked, `狀態 ${r.stayed}，偷看 ${r.peeked}`);
  check('補喊一次才真昏迷，補喊不扣分', r.fake2 === 'ko' && r.fake2NoMiss);

  // 只看得到已經昏迷的狗時開槍，算空喊
  r = await page.evaluate(() => {
    const g = window.__game;
    // 有的狗倒在很窄的地方：每隻昏迷的狗、每個距離都試，找一個站得住又看得到牠的位置
    let d = null;
    let p = null;
    for (const o of g.dogObjs.filter((o) => o.state === 'ko')) {
      for (const dist of [0.9, 1.4, 1.9, 2.4, 3, 3.6]) {
        p = T.spotNear(o, dist);
        if (p) break;
      }
      if (p) {
        d = o;
        break;
      }
    }
    if (!p) return { same: false };
    T.face(p, d);
    g.advance(0.7);
    const before = { misses: g.misses, states: g.dogObjs.map((o) => o.state).join() };
    g.fire();
    return { miss: g.misses - before.misses, same: before.states === g.dogObjs.map((o) => o.state).join() };
  });
  if (r.same) check('只打到已經昏迷的狗算空喊', r.miss === 1);

  check('沒有執行錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

// ── 3. 狗的反應 ──────────────────────────────────────────

console.log('狗的反應');
{
  const page = await open();
  await start(page);
  await newRound(page);

  // 看到玩家不會逃
  let r = await page.evaluate(() => {
    const g = window.__game;
    for (const d of g.dogObjs) {
      // 站在狗的正前方
      const x = d.pos.x + Math.sin(d.facing) * 2;
      const z = d.pos.z + Math.cos(d.facing) * 2;
      T.face({ x, z }, d);
      g.advance(1);
    }
    return g.dogObjs.every((d) => d.state === 'idle');
  });
  check('狗看到玩家本身不會逃', r);

  // 目擊同伴倒下。目擊者自己也可能被同一槍打中，所以重開幾局，直到有目擊者還站著。
  let found = false;
  for (let i = 0; i < 60 && !found; i++) {
    await newRound(page);
    r = await page.evaluate(() => {
      const g = window.__game;
      const t = g.dogObjs.find(
        (t) => T.spotNear(t, 2.2) && g.dogObjs.some((d) => d !== t && d.witnesses(t.pos.x, t.pos.z, g.params)),
      );
      if (!t) return null;
      T.approach(t, 2.2);
      g.advance(0.01);
      const before = g.dogObjs.map((d) => ({ d, x: d.pos.x, z: d.pos.z, hold: d.exitHold }));
      g.fire();
      // 這一槍倒下的狗（可能不只一隻），以及看得到牠們的同伴
      const fallen = g.dogObjs.filter((d) => d.isDown);
      const out = { wrong: [], held: [], moved: [], settled: [] };
      const witnesses = [];
      for (const b of before) {
        if (b.d.isDown) continue;
        const saw = fallen.some((f) => b.d.witnesses(f.pos.x, f.pos.z, g.params));
        if (saw !== (b.d.state === 'flee')) out.wrong.push(`${b.d.activity}:${b.d.state}:saw=${saw}`);
        if (saw) witnesses.push(b);
      }
      out.witnesses = witnesses.length;
      out.bystanders = before.length - fallen.length - witnesses.length;
      if (!witnesses.length) return out;
      // 被嚇到先在原地播結束動作
      const holding = witnesses.filter((w) => w.hold > 0.25);
      out.holding = holding.length;
      g.advance(0.2);
      for (const w of holding) out.held.push(w.d.holdT > 0 && Math.hypot(w.d.pos.x - w.x, w.d.pos.z - w.z) < 0.01);
      out.exitClips = holding.map((w) => window.__artClips().find((c) => c.id === w.d.id).clip);
      g.advance(2.5);
      for (const w of witnesses) out.moved.push(Math.hypot(w.d.pos.x - w.x, w.d.pos.z - w.z) > 0.3 || w.d.state === 'pant');
      g.advance(8);
      for (const w of witnesses) out.settled.push(`${w.d.state}/${window.__artClips().find((c) => c.id === w.d.id).clip}`);
      return out;
    });
    found = !!r && r.witnesses > 0 && r.holding > 0;
  }
  check('看到同伴倒下的狗會逃，沒看到的繼續做自己的事', found && r.wrong.length === 0, `目擊 ${r.witnesses} 隻，沒看到 ${r.bystanders} 隻 ${r.wrong.join(' ')}`);
  check('被嚇到先在原地播結束動作，不是直接變成跑步', r.held.every(Boolean) && r.exitClips.every((c) => /_exit$/.test(c)), r.exitClips.join(','));
  check('結束動作播完就跑開', r.moved.every(Boolean));
  check('逃竄 5 秒後在當下的位置安定下來', r.settled.every((s) => s.startsWith('idle/')), r.settled.join(' '));

  // 被喊中直接倒地，不等結束動作
  await newRound(page);
  r = await page.evaluate(() => {
    const g = window.__game;
    const d = g.dogObjs.find((o) => !o.faker);
    T.approach(d, 2.2);
    g.fire();
    g.advance(0.05);
    return window.__artClips().find((c) => c.id === d.id).clip;
  });
  check('被喊中直接倒地，不等結束動作', /^ko_(side|back)$/.test(r), `動作 ${r}`);

  // 裝昏迷的狗爬走
  await newRound(page);
  r = await page.evaluate(() => {
    const g = window.__game;
    const d = g.dogObjs.find((o) => o.faker);
    T.approach(d, 2.2);
    g.fire();
    const fell = { x: d.pos.x, z: d.pos.z };
    const out = { s0: d.state };
    // 轉身背對牠
    const v = g.player;
    g.setView(v.x, v.z, v.yaw + Math.PI, 0);
    g.advance(1.5);
    out.s1 = d.state; // 背對不到 2 秒：還躺著
    g.advance(1.2);
    out.s2 = d.state; // 超過 2 秒：爬走
    g.advance(7);
    out.s3 = d.state;
    out.away = Math.hypot(d.pos.x - fell.x, d.pos.z - fell.z);
    out.toast = document.getElementById('toast').textContent;
    return out;
  });
  check('玩家背對超過 2 秒，裝昏迷的狗才爬走', r.s0 === 'fake' && r.s1 === 'fake' && r.s2 === 'flee', `${r.s0}→${r.s1}→${r.s2}`);
  check('爬走後在別的地方安定下來，不回原地', r.s3 === 'idle' && r.away > 1, `${r.s3}，離倒下的位置 ${r.away.toFixed(1)} m`);
  check('爬走時有畫面提示（靜音也看得到）', r.toast.includes('溜走'), r.toast);

  await newRound(page);
  r = await page.evaluate(() => {
    const g = window.__game;
    const d = g.dogObjs.find((o) => o.faker);
    // 從 6 m 外喊中：至少先倒下來躺一下
    const p = T.spotNear(d, 7.5);
    if (!p) return null;
    T.face(p, d);
    g.fire();
    g.advance(0.5);
    const s1 = d.state;
    g.advance(1.2);
    return { s1, s2: d.state };
  });
  if (r) check('離 6 m 以上喊中裝昏迷的狗：先倒下，再爬走', r.s1 === 'fake' && r.s2 === 'flee', `${r.s1}→${r.s2}`);

  check('沒有執行錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

// ── 4. 回合結束 ──────────────────────────────────────────

console.log('回合結束');
{
  const page = await open();
  await start(page);
  await newRound(page);
  let r = await page.evaluate(() => {
    const g = window.__game;
    g.setView(0, 13, 0, 1.2);
    g.fire(); // 空喊一次
    g.timeLeft = 0.5;
    g.advance(1);
    return {
      phase: g.phase,
      shown: document.getElementById('result').style.display,
      title: document.getElementById('resultTitle').textContent,
      detail: document.getElementById('resultDetail').textContent,
      roster: document.getElementById('roster').children.length,
      score: document.getElementById('finalScore').textContent,
    };
  });
  check('時間到就結算', r.phase === 'done' && r.shown === 'flex' && r.title === '時間到！');
  check('結算顯示分數、真昏迷隻數、喊的次數、空喊次數、用時', /真昏迷 0\/8 隻・喊了 1 次・空喊 1 次・用時 \d+ 秒/.test(r.detail) && r.score === '0 分', r.detail);
  check('結算列出 8 隻狗的下場', r.roster === 8);

  await page.click('#btnAgain');
  r = await page.evaluate(() => {
    const g = window.__game;
    const out = { phase: g.phase, score: g.score, shouts: g.shouts, time: g.timeLeft };
    // 全部真昏迷：前 7 隻直接設定，最後一隻用喊的
    const last = g.dogObjs.find((d) => !d.faker);
    for (const d of g.dogObjs) {
      if (d === last) continue;
      d.hit();
      d.hit();
    }
    g.advance(1);
    T.approach(last, 2.2);
    const left = Math.floor(g.timeLeft);
    g.fire();
    out.done = g.phase;
    out.title = document.getElementById('resultTitle').textContent;
    out.finalScore = g.score;
    out.expected = 800 + left * g.params.score_time_bonus_per_s;
    out.detail = document.getElementById('resultDetail').textContent;
    return out;
  });
  check('再玩一次會重新開局', r.phase === 'play' && r.score === 0 && r.shouts === 0 && r.time > 179);
  check('8 隻都真昏迷就提早結束', r.done === 'done' && r.title === '全部昏迷！');
  check('剩下的整秒數每秒 +2', r.finalScore === r.expected && /時間加分 \+\d+/.test(r.detail), `${r.finalScore} 分（預期 ${r.expected}）`);
  check('沒有執行錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

// ── 5. 操作 ──────────────────────────────────────────────

console.log('操作');
{
  const page = await open();
  await start(page);
  await newRound(page);
  await page.evaluate(() => window.__game.pause(false));
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const view = () => page.evaluate(() => window.__game.player);

  const v0 = await view();
  // 左手按住搖桿往上推到底，右手同時滑動
  await touch('touchStart', [
    { x: 160, y: 260, id: 1 },
    { x: 640, y: 180, id: 2 },
  ]);
  await touch('touchMove', [
    { x: 160, y: 200, id: 1 },
    { x: 640, y: 180, id: 2 },
  ]);
  const joyShown = await page.evaluate(() => document.getElementById('joy').style.display);
  await touch('touchMove', [
    { x: 160, y: 200, id: 1 },
    { x: 740, y: 150, id: 2 },
  ]);
  const v1 = await view(); // 滑完立刻讀：沒有平滑的話已經到位
  await page.waitForTimeout(700);
  const v2 = await view();
  await touch('touchEnd', []);
  const released = await view();
  await page.waitForTimeout(300);
  const v3 = await view();

  const deg = (r) => (r * 180) / Math.PI;
  check('左半邊按下去出現浮動搖桿', joyShown === 'block');
  check(
    '右半邊滑動瞄準：固定比例（100 px → 25°、30 px → 6°），沒有加速或平滑',
    Math.abs(deg(v1.yaw - v0.yaw) + 25) < 1e-6 && Math.abs(deg(v1.pitch - v0.pitch) - 6) < 1e-6,
    `yaw ${deg(v1.yaw - v0.yaw).toFixed(3)}°，pitch ${deg(v1.pitch - v0.pitch).toFixed(3)}°`,
  );
  const moved = Math.hypot(v2.x - v0.x, v2.z - v0.z);
  check('左搖桿和右手瞄準可以同時用', moved > 0.3 && v2.yaw === v1.yaw, `走了 ${moved.toFixed(2)} m`);
  check('放開後沒有慣性', v3.yaw === v2.yaw && Math.hypot(v3.x - released.x, v3.z - released.z) < 0.06);

  // 備用按鈕
  let r = await page.evaluate(() => {
    const g = window.__game;
    g.advance(1);
    const before = g.shouts;
    document.getElementById('fire').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    return { fired: g.shouts - before, shown: document.getElementById('fire').style.display };
  });
  check('備用按鈕可以開槍', r.fired === 1 && r.shown === 'block');

  // 直向暫停
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => window.__game.portrait);
  r = await page.evaluate(async () => {
    const g = window.__game;
    const t0 = g.timeLeft;
    const s0 = g.shouts;
    g.advance(1);
    await new Promise((res) => setTimeout(res, 500));
    g.fire();
    return { paused: g.timeLeft === t0, noFire: g.shouts === s0, hint: document.getElementById('rotate').style.display };
  });
  check('直向時提示轉橫向，並且暫停', r.paused && r.noFire && r.hint === 'flex');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => !window.__game.portrait);
  r = await page.evaluate(async () => {
    const g = window.__game;
    const t0 = g.timeLeft;
    await new Promise((res) => setTimeout(res, 500));
    return { resumed: g.timeLeft < t0, hint: document.getElementById('rotate').style.display };
  });
  check('轉回橫向就繼續', r.resumed && r.hint === 'none');
  check('沒有執行錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

// ── 6. 場景碰撞 ──────────────────────────────────────────

console.log('場景碰撞');
{
  const page = await open();
  await start(page);
  const r = await page.evaluate(() => ({
    north: T.walk(8, -0.5, -1, 0, 4),
    south: T.walk(8, 1.5, -1, 0, 4),
    back: T.walk(4, 0.5, 1, 0, 4),
    wallS: T.walk(8, 3, -1, 0, 4),
    wallN: T.walk(8, -5, -1, 0, 4),
    table: T.walk(9.95, 12, 0, -1, 5),
    fence: T.walk(0, 12.5, 0, 1, 8),
  }));
  check('東側門口：從院子走北側和南半段都能進書房', r.north.x < 5 && r.south.x < 5, `北側到 x=${r.north.x}，南半段到 x=${r.south.x}`);
  check('從書房也能走回院子', r.back.x > 7, `到 x=${r.back.x}`);
  check('門口以外東牆會擋住，停在約 x=6.44', Math.abs(r.wallS.x - 6.44) < 0.02 && Math.abs(r.wallN.x - 6.44) < 0.02, `x=${r.wallS.x}／${r.wallN.x}`);
  check('院子矮桌擋得住', Math.abs(r.table.z - 9.55) < 0.02, `停在 z=${r.table.z}`);
  check('圍籬擋得住，走不出院子', r.fence.z < 16, `停在 z=${r.fence.z}`);
  await page.close();
}

// ── 7. 其他模式 ──────────────────────────────────────────

console.log('其他模式');
{
  let page = await open('?art=1');
  await start(page);
  let r = await page.evaluate(() => {
    const g = window.__game;
    let all = true;
    for (let i = 0; i < 12; i++) {
      g.startRound();
      const kinds = g.dogObjs.map((d) => d.activity);
      if (!['sun', 'music', 'peek'].every((k) => kinds.includes(k))) all = false;
    }
    return all;
  });
  check('?art=1 固定出現曬太陽、聽音樂、躲貓貓', r);
  await newRound(page);
  r = await page.evaluate(() => {
    const clips = window.__artClips();
    const music = clips.find((c) => c.activity === 'music');
    const d = window.__game.dogObjs.find((o) => o.activity === 'music');
    const model = d.root.getObjectByName('artDog');
    let bookVisible = false;
    model.traverse((o) => {
      if (/^(Book|Glasses)/.test(o.name) && o.visible) bookVisible = true;
    });
    return { clip: music.clip, outfit: music.outfit, bookVisible };
  });
  check('聽音樂的狗戴耳機、不拿書，循環是 music', r.clip === 'music' && r.outfit === 'music' && !r.bookVisible, JSON.stringify(r));
  check('?art=1 沒有執行錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();

  page = await open('?art=0');
  await start(page);
  await newRound(page, false);
  r = await page.evaluate(() => {
    const g = window.__game;
    const d = g.dogObjs.find((o) => !o.faker);
    T.approach(d, 2.2);
    g.fire();
    return { block: g.world.group.visible && !g.world.scene.getObjectByName('artScene'), noArt: g.dogObjs.every((o) => !o.hasArt), state: d.state };
  });
  check('?art=0 退回方塊場景和方塊狗，照樣能玩', r.block && r.noArt && r.state === 'ko', JSON.stringify(r));
  check('?art=0 沒有執行錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();

  page = await open('', { dog_flee_on_sight: true });
  await start(page);
  await newRound(page);
  r = await page.evaluate(() => {
    const g = window.__game;
    const d = g.dogObjs.find((o) => T.spotNear(o, 2));
    const x = d.pos.x + Math.sin(d.facing) * 1.5;
    const z = d.pos.z + Math.cos(d.facing) * 1.5;
    T.face({ x, z }, d);
    g.advance(0.5);
    return d.state;
  });
  check('dog_flee_on_sight 打開後，狗看到玩家就逃（預設關閉）', r === 'flee', `狀態 ${r}`);
  await page.close();
}

// ── 8. 狗的模型與表情 ────────────────────────────────────

console.log('狗的模型與表情');
{
  const page = await open('?art=1');
  const requested = page.glbs;
  await start(page);
  await newRound(page);

  let r = await page.evaluate(() => {
    const g = window.__game;
    const need = ['Dog', 'Body', 'Head', 'Crown', 'Leg0', 'Leg1', 'Leg2', 'Leg3', 'Tail', 'EarL', 'EarR', 'EyeL', 'EyeR', 'EyeXL', 'EyeXR', 'Tongue'];
    const missing = [];
    let tris = 0;
    let meshes = 0;
    for (const d of g.dogObjs) {
      const model = d.root.getObjectByName('artDog');
      for (const n of need) if (!model || !model.getObjectByName(n)) missing.push(d.activity + ':' + n);
      model?.traverse((o) => {
        if (!o.isMesh) return;
        meshes++;
        tris += o.geometry.attributes.position.count / 3;
      });
    }
    const outfits = Object.fromEntries(window.__artClips().map((c) => [c.activity, c.outfit]));
    const coats = new Set(window.__artClips().map((c) => c.coat));
    // 站在院子中間往屋子看，量一次整個畫面的 draw call
    g.setView(0, 14, 0, -0.1);
    g.advance(0.02);
    g.renderer.render(g.world.scene, g.camera);
    return { missing, tris: Math.round(tris / g.dogObjs.length), meshes: Math.round(meshes / g.dogObjs.length), outfits, coats: coats.size, calls: g.renderer.info.render.calls };
  });
  check('每隻狗都有動畫要用的全部節點', r.missing.length === 0, r.missing.join(' '));
  check('低面數：每隻狗不到 3000 個三角形、20 個網格以內', r.tris < 3000 && r.meshes <= 20, `${r.tris} 個三角形／${r.meshes} 個網格`);
  check(
    '活動有對應的裝扮（墨鏡金鍊、耳機）',
    r.outfits.sun === 'rich' && r.outfits.music === 'music' && (!r.outfits.cook || r.outfits.cook === 'cook') && (!r.outfits.read || r.outfits.read === 'read'),
    JSON.stringify(r.outfits),
  );
  check('場上有不只一種毛色', r.coats >= 2, `${r.coats} 種`);
  check('整個畫面的 draw call 在 260 以內', r.calls > 0 && r.calls <= 260, `${r.calls}`);
  check('只下載場景，不再下載舊的狗模型和動作檔', requested.length === 1 && requested[0] === 'house_scene.glb', requested.join(','));

  // 真昏迷和裝昏迷：一樣的倒法、一樣的 ✕ 眼；偷看時才睜開一隻眼睛
  r = await page.evaluate(() => {
    const g = window.__game;
    const face = (d) => {
      const m = d.root.getObjectByName('artDog');
      const vis = (n) => m.getObjectByName(n).visible;
      return { x: [vis('EyeXL'), vis('EyeXR')], eye: [vis('EyeL'), vis('EyeR')], tongue: vis('Tongue') };
    };
    const clipOf = (d) => window.__artClips().find((c) => c.id === d.id);
    const real = g.dogObjs.find((d) => !d.faker);
    const faker = g.dogObjs.find((d) => d.faker);
    const out = { before: face(real) };
    // 站在裝昏迷的狗旁邊看著牠，牠才不會爬走
    T.approach(faker, 2.2);
    real.hit();
    faker.hit();
    for (let t = 0; t < 1.6; t += 0.1) {
      g.advance(0.1);
      T.face(g.player, faker);
    }
    out.real = { state: real.state, clip: clipOf(real).clip, fall: clipOf(real).fall, ...face(real) };
    out.fake = { state: faker.state, clip: clipOf(faker).clip, fall: clipOf(faker).fall, ...face(faker) };
    // 繼續看著，等牠偷看
    out.peek = null;
    for (let t = 0; t < 8 && !out.peek; t += 0.1) {
      g.advance(0.1);
      T.face(g.player, faker);
      if (faker.peeking > 0.5) out.peek = face(faker);
    }
    for (let t = 0; t < 3.5 && faker.peeking > 0; t += 0.1) {
      g.advance(0.1);
      T.face(g.player, faker);
    }
    g.advance(0.3);
    out.after = { state: faker.state, ...face(faker) };
    return out;
  });
  const downFace = (f) => f.x[0] && f.x[1] && !f.eye[0] && !f.eye[1] && f.tongue;
  check('平常是正常的眼睛，沒有 ✕', r.before.eye[0] && r.before.eye[1] && !r.before.x[0] && !r.before.x[1]);
  check('真昏迷：倒下、✕ 眼、吐舌頭', r.real.state === 'ko' && r.real.clip === 'ko_' + r.real.fall && downFace(r.real), JSON.stringify(r.real));
  check('裝昏迷倒下時看起來和真昏迷一樣', r.fake.state === 'fake' && r.fake.clip === 'ko_' + r.fake.fall && downFace(r.fake), JSON.stringify(r.fake));
  check('偷看時只睜開一隻眼睛', !!r.peek && r.peek.eye[0] && !r.peek.eye[1] && !r.peek.x[0] && r.peek.x[1], JSON.stringify(r.peek));
  check('看完又變回 ✕ 眼', r.after.state === 'fake' && downFace(r.after), JSON.stringify(r.after));

  // 偷溜和逃跑用不同的動作
  r = await page.evaluate(() => {
    const g = window.__game;
    const clipOf = (d) => window.__artClips().find((c) => c.id === d.id).clip;
    const faker = g.dogObjs.find((d) => d.state === 'fake');
    const p = T.spotNear(faker, 8) || { x: faker.pos.x + 8, z: faker.pos.z };
    const out = {};
    for (let t = 0; t < 6 && faker.state === 'fake'; t += 0.1) {
      g.setView(p.x, p.z, 0, 0);
      g.advance(0.1);
    }
    // 爬起來的那一下過了之後、還在溜的時候取樣
    out.creep = `${faker.state}/${clipOf(faker)}`;
    for (let t = 0; t < 1.2 && faker.state === 'flee' && out.creep !== 'flee/creep'; t += 0.05) {
      g.advance(0.05);
      if (faker.state === 'flee') out.creep = `${faker.state}/${clipOf(faker)}`;
    }
    const other = g.dogObjs.find((d) => d.state === 'idle' && !d.displaced);
    other.panic(g.params);
    g.advance(1.2);
    out.run = `${other.state}/${clipOf(other)}`;
    return out;
  });
  check('裝昏迷的狗爬起來是踮腳偷溜', r.creep === 'flee/creep', r.creep);
  check('被嚇到的狗是狂奔', r.run === 'flee/run', r.run);
  check('狗的模型沒有執行錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

await browser.close();
server.close();
console.log(`\n${passed} 項通過` + (failed ? `，${failed} 項沒過` : ''));
process.exit(failed ? 1 : 0);
