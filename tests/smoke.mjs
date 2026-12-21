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
  const models = [];
  page.on('request', (q) => {
    if (/\.(glb|gltf|bin|png|jpg|webp)$/.test(q.url())) models.push(q.url().split('/').pop());
  });
  page.models = models;
  await page.route('**/params.json', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), ...overrides } });
  });
  await page.goto(BASE + query, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__game && window.__game.phase === 'menu' && window.__game.dogObjs.length > 0, null, {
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
    const a = new g.THREE.Vector3();
    const h = new g.THREE.Vector3();
    /** 站不站得住（不在牆或家具裡）。 */
    T.standable = (x, z) => {
      if (Math.abs(x) > 14.3 || Math.abs(z) > 14.3) return false;
      const probe = { x, y: 0, z };
      g.world.resolve(probe, 0.3);
      return Math.hypot(probe.x - x, probe.z - z) < 1e-6;
    };
    /** 從 (x, z) 的眼睛高度看不看得到這隻狗（肚子或頭）。 */
    T.sees = (x, z, d) => {
      d.aimPoint(a);
      d.headPoint(h);
      return !g.world.sightBlocked(x, 1.6, z, a.x, a.y, a.z) || !g.world.sightBlocked(x, 1.6, z, h.x, h.y, h.z);
    };
    /** 狗身邊一個站得住的位置。seen：要看得到牠，還是要被擋住。 */
    T.spotNear = (d, dist, seen = true) => {
      for (let k = 0; k < 72; k++) {
        const ang = d.facing + 0.3 + (k * Math.PI * 2) / 72;
        const x = d.pos.x + Math.sin(ang) * dist;
        const z = d.pos.z + Math.cos(ang) * dist;
        if (!T.standable(x, z)) continue;
        if (T.sees(x, z, d) === seen) return { x, z };
      }
      return null;
    };
    /** 站在 p，把準心對準狗。 */
    T.face = (p, d) => g.aimAt(d, p.x, p.z);
    /** 準心往旁邊偏幾度。 */
    T.nudge = (deg) => {
      const v = g.player;
      g.setView(v.x, v.z, v.yaw + (deg * Math.PI) / 180, v.pitch);
    };
    /** 走到狗旁邊、把準心對準牠。對不到（被擋住、被別隻狗搶走）就換位置。 */
    T.approach = (d, dist = 2.5) => {
      for (const r of [dist, dist * 0.75, dist * 1.3, dist * 0.55, dist * 1.6, dist * 2]) {
        for (let k = 0; k < 72; k++) {
          const ang = d.facing + 0.3 + (k * Math.PI * 2) / 72;
          const x = d.pos.x + Math.sin(ang) * r;
          const z = d.pos.z + Math.cos(ang) * r;
          if (!T.standable(x, z) || !T.sees(x, z, d)) continue;
          g.aimAt(d, x, z);
          if (g.aimed === d.id) return true;
        }
      }
      throw new Error(`找不到可以瞄準 ${d.activity} 狗的位置`);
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
    /** 畫面上看得到幾隻狗（在鏡頭的視錐裡，不管有沒有被擋住）。 */
    T.inView = () => {
      g.advance(0.0001);
      const v = new g.THREE.Vector3();
      return g.dogObjs.filter((d) => {
        d.aimPoint(v);
        v.project(g.camera);
        return v.z < 1 && Math.abs(v.x) < 0.9 && Math.abs(v.y) < 0.9;
      });
    };
    /** 狗有沒有站在牆或高的家具裡面。 */
    T.inWall = (d) =>
      g.world.colliders.some(
        (c) => !c.veil && c.h > 0.62 && d.pos.x > c.minX + 0.05 && d.pos.x < c.maxX - 0.05 && d.pos.z > c.minZ + 0.05 && d.pos.z < c.maxZ - 0.05,
      );
  });
}

/** 重新開一局，等狗進入活動循環。 */
async function newRound(page) {
  await page.evaluate(() => {
    window.__game.startRound();
    window.__game.advance(2.5);
  });
}

// ── 1. 載入與開局 ────────────────────────────────────────

console.log('載入與開局');
{
  const page = await open();
  const intro = await page.evaluate(() => ['introTime', 'introDogs', 'introFakes'].map((id) => document.getElementById(id).textContent).join('/'));
  check('開始畫面的說明跟著參數走', intro === '3 分鐘/20/5', intro);
  await start(page);
  await newRound(page);
  const s = await page.evaluate(() => {
    const g = window.__game;
    const scene = g.world.scene;
    return {
      colliders: g.world.colliders.length,
      house: ['houseBody', 'houseGlass', 'houseTop', 'clouds', 'TVScreen'].filter((n) => !scene.getObjectByName(n)),
      dogs: g.dogObjs.length,
      fakers: g.dogObjs.filter((d) => d.faker).length,
      models: g.dogObjs.every((d) => d.root.getObjectByName('artDog')),
      clips: window.__artClips().map((c) => c.clip),
      time: document.getElementById('time').textContent,
      ko: document.getElementById('ko').textContent,
      spots: g.world.spots.length,
      hides: g.world.hideSpots.length,
    };
  });
  check('場景是程式產生的：房子、玻璃、屋頂、雲、電視都在', s.house.length === 0, s.house.join(','));
  check('場景有碰撞盒', s.colliders > 100, `${s.colliders} 個`);
  check('不下載任何模型或貼圖', page.models.length === 0, page.models.join(','));
  check('一局 20 隻狗，5 隻會裝昏迷', s.dogs === 20 && s.fakers === 5, `${s.dogs} 隻／${s.fakers} 隻`);
  check('每隻狗都有模型，正在做自己的活動', s.models && s.clips.every((c) => c && c !== 'walk'), s.clips.join(','));
  check('HUD 顯示時間和昏迷數', /^2:5\d$/.test(s.time) && s.ko === '昏迷 0/20', `${s.time}／${s.ko}`);
  check('活動點比狗多，躲藏點夠用', s.spots >= 24 && s.hides >= 12, `${s.spots} 個活動點／${s.hides} 個躲藏點`);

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
        kinds: Object.keys(count).length,
        spots: new Set(g.dogObjs.map((d) => d.spot)).size,
      });
    }
    return out;
  });
  check('每局都是 20 隻、5 隻裝昏迷、活動點不重複', rounds.every((r) => r.n === 20 && r.fakers === 5 && r.spots === 20));
  check('同一種角色最多 3 隻', rounds.every((r) => r.maxSame <= 3), `最多 ${Math.max(...rounds.map((r) => r.maxSame))} 隻`);
  check('每局至少有 7 種活動', rounds.every((r) => r.kinds >= 7), `最少 ${Math.min(...rounds.map((r) => r.kinds))} 種`);
  check('沒有載入錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

// ── 2. 準心射擊、命中、計分 ──────────────────────────────

console.log('準心射擊、命中、計分');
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

  // 要對準：狗在畫面裡但準心沒對到，打不中
  r = await page.evaluate(() => {
    const g = window.__game;
    const out = {};
    for (const d of g.dogObjs.filter((o) => o.state === 'idle')) {
      const p = T.spotNear(d, 4);
      if (!p) continue;
      T.face(p, d);
      if (g.aimed !== d.id) continue;
      out.onAim = document.getElementById('cross').classList.contains('on') || (g.advance(0.02), T.face(p, d), g.advance(0.0001), document.getElementById('cross').classList.contains('on'));
      // 準心往旁邊偏 16 度：狗還在畫面裡，但沒對到任何一隻
      let off = 0;
      for (const deg of [16, -16, 22, -22]) {
        T.face(p, d);
        T.nudge(deg);
        if (g.aimed === null && T.inView().includes(d)) {
          off = deg;
          break;
        }
      }
      if (!off) continue;
      g.advance(0.02);
      out.offCross = document.getElementById('cross').classList.contains('on');
      g.advance(0.7);
      T.face(p, d);
      T.nudge(off);
      const m = g.misses;
      g.fire();
      out.offHit = d.isDown;
      out.offMiss = g.misses - m;
      out.anyDown = g.dogObjs.some((o) => o.isDown);
      // 偏 2 度以內：有瞄準輔助，打得中
      g.advance(0.7);
      T.face(p, d);
      T.nudge(2);
      out.assistAimed = g.aimed === d.id;
      g.fire();
      out.assistHit = d.isDown;
      break;
    }
    return out;
  });
  check('準心對到狗會變色', r.onAim === true);
  check('狗在畫面裡但準心沒對到：打不中，算空喊', r.offHit === false && r.offMiss === 1 && r.anyDown === false && r.offCross === false, JSON.stringify(r));
  check('準心偏一點點（2 度）有瞄準輔助，打得中', r.assistAimed && r.assistHit === true);

  // 一槍只打一隻
  let single = null;
  for (let i = 0; i < 30 && !single; i++) {
    await newRound(page);
    single = await page.evaluate(() => {
      const g = window.__game;
      for (const d of g.dogObjs) {
        for (const dist of [5, 7, 3.5]) {
          const p = T.spotNear(d, dist);
          if (!p) continue;
          T.face(p, d);
          if (g.aimed !== d.id) continue;
          const seen = T.inView().filter((o) => T.sees(p.x, p.z, o));
          if (seen.length < 3) continue;
          T.face(p, d);
          g.fire();
          return { seen: seen.length, down: g.dogObjs.filter((o) => o.isDown).length, target: d.isDown };
        }
      }
      return null;
    });
  }
  check('畫面裡有好幾隻狗時，一槍只打中準心對到的那一隻', !!single && single.down === 1 && single.target, JSON.stringify(single));

  // 隔牆、背對、太遠
  await newRound(page);
  r = await page.evaluate(() => {
    const g = window.__game;
    const out = {};
    const idle = () => g.dogObjs.filter((d) => d.state === 'idle');
    // 隔牆：找一隻牆後面的狗，準心對著牠的方向
    for (const d of idle()) {
      const p = T.spotNear(d, 3, false);
      if (!p) continue;
      T.face(p, d);
      g.advance(0.7);
      T.face(p, d);
      out.wallAimed = g.aimed;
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
      const q = T.spotNear(d, 11.2);
      if (!p || !q) continue;
      T.face(p, d);
      g.advance(0.7);
      T.face(p, d);
      g.fire();
      out.far = d.isDown;
      T.face(q, d);
      if (g.aimed !== d.id) continue;
      g.advance(0.7);
      T.face(q, d);
      g.fire();
      out.near = d.isDown;
      break;
    }
    // 窗戶：站在院子裡，視線穿過客廳南邊的窗戶（窗台 0.9 m）
    const w = g.world;
    out.window = w.sightBlocked(2.75, 1.6, 5, 2.75, 1.3, 0);
    out.sill = w.sightBlocked(2.75, 1.6, 5, 2.75, 0.2, 0.5);
    out.solid = w.sightBlocked(3.75, 1.6, 5, 3.75, 1.3, 0);
    // 水池只擋路，不擋視線
    out.pool = w.sightBlocked(9.5, 1.6, 6.5, 9.5, 0.4, 11.5);
    return out;
  });
  check('隔著牆打不中，準心也不會變色', r.wall === false && r.wallAimed === null, JSON.stringify({ wall: r.wall, aimed: r.wallAimed }));
  check('背對著狗打不中', r.behind === false);
  check('超過 12 m 打不中', r.far === false);
  if (r.near !== undefined) check('12 m 內就打得中', r.near === true);
  check('視線穿得過窗戶，穿不過窗台下面和牆', r.window === false && r.sill === true && r.solid === true, JSON.stringify(r));
  check('游泳池不擋視線', r.pool === false);

  // 躲貓貓：縮在簾子後面打不到，探出來才打得到
  let peek = null;
  for (let i = 0; i < 20 && !peek; i++) {
    await newRound(page);
    peek = await page.evaluate(() => {
      const g = window.__game;
      const d = g.dogObjs.find((o) => o.activity === 'peek');
      if (!d) return null;
      const x = d.pos.x + Math.sin(d.facing) * 3;
      const z = d.pos.z + Math.cos(d.facing) * 3;
      let on = 0;
      let off = 0;
      for (let t = 0; t < 7.2; t += 0.1) {
        g.advance(0.1);
        g.aimAt(d, x, z);
        if (g.aimed === d.id) on++;
        else off++;
      }
      return { on, off };
    });
  }
  check('躲貓貓的狗：縮在簾子後面打不到，探出來才打得到', !!peek && peek.on > 10 && peek.off > 10, JSON.stringify(peek));

  // 真昏迷、裝昏迷
  await newRound(page);
  r = await page.evaluate(() => {
    const g = window.__game;
    const out = {};
    const real = g.dogObjs.find((d) => !d.faker);
    T.approach(real, 2.2);
    const kick0 = g.hand.kick;
    g.fire();
    out.real = real.state;
    out.koAfterReal = T.ko();
    out.scoreAfterReal = g.score;
    g.advance(0.03);
    out.kick = [kick0, g.hand.kick, g.hand.visible];
    out.hud = document.getElementById('ko').textContent;
    out.again = real.hit();

    // 裝昏迷的狗：先確定牠還在原地做自己的事
    g.advance(8); // 等被嚇到的狗安定下來
    const faker = g.dogObjs.find((d) => d.faker && d.state === 'idle');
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
    out.fakeAimed = g.aimed === faker.id;
    g.fire();
    out.fake2 = faker.state;
    out.fake2NoMiss = g.misses === missBefore2;
    out.fooled = faker.fooledOnce;
    return out;
  });
  check('喊中的狗真昏迷，+100 分', r.real === 'ko' && r.koAfterReal === 1 && r.scoreAfterReal === 100, `${r.scoreAfterReal} 分`);
  check('開槍時手會往後頓', r.kick[0] < 0.01 && r.kick[1] > 0.2 && r.kick[2] === true, r.kick.map((k) => (typeof k === 'number' ? k.toFixed(2) : k)).join('/'));
  check('HUD 的昏迷數跟著更新', r.hud === '昏迷 1/20', r.hud);
  check('已經真昏迷的狗再被喊到沒有作用', r.again === 'none');
  check('會裝昏迷的狗第一次只是裝的，不算昏迷也不算空喊', r.fake1 === 'fake' && r.fakeNoMiss);
  check('玩家看著牠時不會爬走，但會睜眼偷看', r.stayed === 'fake' && r.peeked, `狀態 ${r.stayed}，偷看 ${r.peeked}`);
  check('補喊一次才真昏迷，補喊不扣分', r.fakeAimed && r.fake2 === 'ko' && r.fake2NoMiss);

  // 準心只對到已經昏迷的狗時開槍，算空喊；但準心照樣變色（不洩漏誰是裝的）
  r = await page.evaluate(() => {
    const g = window.__game;
    for (const o of g.dogObjs.filter((o) => o.state === 'ko')) {
      for (const dist of [1.4, 1.9, 2.4, 3, 3.6]) {
        const p = T.spotNear(o, dist);
        if (!p) continue;
        T.face(p, o);
        if (g.aimed !== o.id) continue;
        g.advance(0.7);
        T.face(p, o);
        g.advance(0.0001);
        const before = { misses: g.misses, states: g.dogObjs.map((x) => x.state).join() };
        const cross = document.getElementById('cross').classList.contains('on');
        g.fire();
        return { cross, miss: g.misses - before.misses, same: before.states === g.dogObjs.map((x) => x.state).join() };
      }
    }
    return null;
  });
  if (r) check('準心只對到已經昏迷的狗：算空喊，準心照樣變色', r.miss === 1 && r.same && r.cross, JSON.stringify(r));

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
      g.advance(0.5);
    }
    return g.dogObjs.every((d) => d.state === 'idle');
  });
  check('狗看到玩家本身不會逃', r);

  // 目擊同伴倒下
  let found = false;
  for (let i = 0; i < 60 && !found; i++) {
    await newRound(page);
    r = await page.evaluate(() => {
      const g = window.__game;
      const t = g.dogObjs.find((t) => T.spotNear(t, 2.2) && g.dogObjs.some((d) => d !== t && d.witnesses(t.pos.x, t.pos.z, g.params)));
      if (!t) return null;
      T.approach(t, 2.2);
      const before = g.dogObjs.map((d) => ({ d, x: d.pos.x, z: d.pos.z, hold: d.exitHold }));
      g.fire();
      const fallen = g.dogObjs.filter((d) => d.isDown);
      const out = { fallen: fallen.length, wrong: [], held: [], moved: [], settled: [] };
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
      out.inWall = g.dogObjs.filter((d) => T.inWall(d)).length;
      return out;
    });
    found = !!r && r.witnesses > 0 && r.holding > 0 && r.bystanders > 0;
  }
  check('看到同伴倒下的狗會逃，沒看到的繼續做自己的事', found && r.fallen === 1 && r.wrong.length === 0, `目擊 ${r.witnesses} 隻，沒看到 ${r.bystanders} 隻 ${r.wrong.join(' ')}`);
  check('被嚇到先在原地播結束動作，不是直接變成跑步', r.held.every(Boolean) && r.exitClips.every((c) => /_exit$/.test(c)), r.exitClips.join(','));
  check('結束動作播完就跑開', r.moved.every(Boolean));
  check('逃竄 5 秒後在當下的位置安定下來，沒有卡在牆裡', r.settled.every((s) => s.startsWith('idle/')) && r.inWall === 0, r.settled.join(' '));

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
    for (const d of g.dogObjs.filter((o) => o.faker)) {
      // 從 6 m 外喊中：至少先倒下來躺一下
      const p = T.spotNear(d, 7.5);
      if (!p) continue;
      T.face(p, d);
      if (g.aimed !== d.id) continue;
      g.fire();
      g.advance(0.5);
      const s1 = d.state;
      g.advance(1.2);
      return { s1, s2: d.state };
    }
    return null;
  });
  if (r) check('離 6 m 以上喊中裝昏迷的狗：先倒下，再爬走', r.s1 === 'fake' && r.s2 === 'flee', `${r.s1}→${r.s2}`);

  // 會繞牆走門：每一隻都裝昏迷、都爬走，看牠們到不到得了躲藏點
  await newRound(page);
  r = await page.evaluate(() => {
    const g = window.__game;
    const w = g.world;
    const dogs = g.dogObjs;
    for (const d of dogs) d.faker = true;
    g.setView(14.2, 14.2, 0, 0);
    const from = dogs.map((d) => ({ x: d.pos.x, z: d.pos.z }));
    for (const d of dogs) d.hit();
    let stuck = 0;
    for (let t = 0; t < 12; t += 0.25) {
      g.advance(0.25);
      stuck += dogs.filter((d) => T.inWall(d)).length;
    }
    const reached = dogs.filter((d) => d.state === 'idle' && Math.min(...w.hideSpots.map((h) => Math.hypot(h.x - d.pos.x, h.z - d.pos.z)) ) < 0.8).length;
    const moved = dogs.filter((d, i) => Math.hypot(d.pos.x - from[i].x, d.pos.z - from[i].z) > 2).length;
    // 被嚇到的狗也一樣不會卡牆
    for (const d of dogs) d.panic(g.params);
    const at = dogs.map((d) => ({ x: d.pos.x, z: d.pos.z }));
    const far = dogs.map(() => 0);
    for (let t = 0; t < 7; t += 0.25) {
      g.advance(0.25);
      stuck += dogs.filter((d) => T.inWall(d)).length;
      dogs.forEach((d, i) => (far[i] = Math.max(far[i], Math.hypot(d.pos.x - at[i].x, d.pos.z - at[i].z))));
    }
    return { n: dogs.length, reached, moved, stuck, ran: far.filter((f) => f > 2).length };
  });
  check('裝昏迷的狗會繞過牆、穿過門，走到躲藏點', r.reached === r.n && r.moved === r.n, `${r.reached}/${r.n} 隻到了躲藏點`);
  check('逃竄和爬走的狗不會卡在牆或家具裡', r.stuck === 0 && r.ran >= r.n - 2, `卡住 ${r.stuck} 次，${r.ran}/${r.n} 隻跑開 2 m 以上`);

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
    g.advance(1.5);
    const roster = document.getElementById('roster').getBoundingClientRect();
    const again = document.getElementById('btnAgain').getBoundingClientRect();
    return {
      phase: g.phase,
      shown: document.getElementById('result').style.display,
      title: document.getElementById('resultTitle').textContent,
      detail: document.getElementById('resultDetail').textContent,
      roster: document.getElementById('roster').children.length,
      score: document.getElementById('finalScore').textContent,
      fits: roster.top >= 0 && again.bottom <= window.innerHeight,
      hand: g.hand.visible,
    };
  });
  check('時間到就結算', r.phase === 'done' && r.shown === 'flex' && r.title === '時間到！');
  check('結算顯示分數、真昏迷隻數、喊的次數、空喊次數、用時', /真昏迷 0\/20 隻・喊了 1 次・空喊 1 次・用時 \d+ 秒/.test(r.detail) && r.score === '0 分', r.detail);
  check('結算列出 20 隻狗的下場，手機橫向一頁放得下', r.roster === 20 && r.fits);
  check('結算時手收起來', r.hand === false);

  await page.click('#btnAgain');
  r = await page.evaluate(() => {
    const g = window.__game;
    const out = { phase: g.phase, score: g.score, shouts: g.shouts, time: g.timeLeft };
    // 全部真昏迷：前 19 隻直接設定，最後一隻用喊的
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
    out.expected = g.dogObjs.length * g.params.score_per_ko + left * g.params.score_time_bonus_per_s;
    out.detail = document.getElementById('resultDetail').textContent;
    return out;
  });
  check('再玩一次會重新開局', r.phase === 'play' && r.score === 0 && r.shouts === 0 && r.time > 179);
  check('20 隻都真昏迷就提早結束', r.done === 'done' && r.title === '全部昏迷！');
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

// ── 6. 場景 ──────────────────────────────────────────────

console.log('場景');
{
  const page = await open();
  await start(page);
  const r = await page.evaluate(() => {
    const g = window.__game;
    const w = g.world;
    const out = {
      slide: T.walk(0, 6, 0, -1, 8),
      wallS: T.walk(3.75, 6, 0, -1, 6),
      front: T.walk(8, -4.8, -1, 0, 6),
      wallE: T.walk(8, -3.2, -1, 0, 6),
      bath: T.walk(-9.9, -4.8, 0, -1, 4),
      pool: T.walk(8.65, 6.4, 0, 1, 3),
      fence: T.walk(0, 12.5, 0, 1, 8),
    };
    // 每個活動點、每個躲藏點，狗都走得到
    const far = (list) => w.nav.distances(0, 12.5, list).filter((d) => !Number.isFinite(d)).length;
    out.spotsCut = far(w.spots);
    out.hidesCut = far(w.hideSpots);
    out.hidesInWall = w.hideSpots.filter((h) => !T.standable(h.x, h.z)).length;
    // 每個房間玩家都走得進去（房間中間站得住，而且有路）
    const rooms = { 浴室: [-10.2, -8.6], 主臥: [-6.2, -7.2], 書房: [-1.6, -7.2], 小孩房: [2.6, -6.6], 走廊: [-8, -4.8], 廚房: [-5.2, 0.9], 客廳: [-2.6, 0.6] };
    out.rooms = Object.entries(rooms)
      .filter(([, [x, z]]) => !T.standable(x, z) || !Number.isFinite(w.nav.distances(0, 12.5, [{ x, z }])[0]))
      .map(([n]) => n);
    // 每個活動點的狗都有站得住、瞄得到的位置
    out.unreachable = [];
    for (let round = 0; round < 6; round++) {
      g.startRound();
      g.advance(2.5);
      for (const d of g.dogObjs) {
        if (d.activity === 'peek') continue; // 躲貓貓要等牠探頭，前面測過
        let ok = false;
        for (const dist of [2.5, 1.8, 3.5, 5]) {
          const p = T.spotNear(d, dist);
          if (!p) continue;
          T.face(p, d);
          if (g.aimed === d.id) {
            ok = true;
            break;
          }
        }
        if (!ok) out.unreachable.push(`${d.activity}(${d.spot.x},${d.spot.z})`);
      }
    }
    // 屋頂和天花板可以掀開（除錯俯視用），平常蓋著
    out.roof = w.house.top.visible;
    return out;
  });
  check('從院子走落地門進客廳', r.slide.z < 1, `到 z=${r.slide.z}`);
  check('落地門旁邊的牆擋得住', Math.abs(r.wallS.z - 2.4) < 0.03, `停在 z=${r.wallS.z}`);
  check('從東邊大門走進屋裡', r.front.x < 3.5, `到 x=${r.front.x}`);
  check('大門以外東牆會擋住', Math.abs(r.wallE.x - 4.4) < 0.03, `停在 x=${r.wallE.x}`);
  check('從走廊走進浴室', r.bath.z < -6.5, `到 z=${r.bath.z}`);
  check('游泳池走不進去', Math.abs(r.pool.z - 6.7) < 0.03, `停在 z=${r.pool.z}`);
  check('圍籬擋得住，走不出院子', r.fence.z <= 14.71, `停在 z=${r.fence.z}`);
  check('每個房間都走得進去', r.rooms.length === 0, r.rooms.join(','));
  check('每個活動點和躲藏點狗都走得到，躲藏點不在牆或家具裡', r.spotsCut === 0 && r.hidesCut === 0 && r.hidesInWall === 0, JSON.stringify([r.spotsCut, r.hidesCut, r.hidesInWall]));
  check('每個活動點的狗都有站得住、瞄得到的位置', r.unreachable.length === 0, [...new Set(r.unreachable)].join(' '));
  check('屋頂平常蓋著', r.roof === true);
  check('沒有執行錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

// ── 7. 其他模式 ──────────────────────────────────────────

console.log('其他模式');
{
  let page = await open('', { dog_flee_on_sight: true });
  await start(page);
  await newRound(page);
  let r = await page.evaluate(() => {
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

  page = await open('', { hand: false, dog_count: 8, fake_count: 2, max_same_role_per_match: 2, match_length_s: 90 });
  const intro = await page.evaluate(() => ['introTime', 'introDogs', 'introFakes'].map((id) => document.getElementById(id).textContent).join('/'));
  await start(page);
  await newRound(page);
  r = await page.evaluate(() => {
    const g = window.__game;
    g.advance(1);
    const d = g.dogObjs.find((o) => !o.faker);
    T.approach(d, 2.2);
    g.fire();
    g.advance(0.05);
    return { hand: g.hand.visible, dogs: g.dogObjs.length, fakers: g.dogObjs.filter((o) => o.faker).length, state: d.state, ko: document.getElementById('ko').textContent };
  });
  check('params.json 可以關掉手、改狗的數量和時間', r.hand === false && r.dogs === 8 && r.fakers === 2 && r.state === 'ko' && r.ko === '昏迷 1/8' && intro === '90 秒/8/2', JSON.stringify(r) + ' ' + intro);
  check('改參數後沒有執行錯誤', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

// ── 8. 狗的模型與表情 ────────────────────────────────────

console.log('狗的模型與表情');
{
  const page = await open();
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
    const music = window.__artClips().find((c) => c.activity === 'music');
    // 站在院子裡往屋子看、站在浴室裡面壁，各量一次整個畫面
    const measure = (x, z, yaw) => {
      g.setView(x, z, yaw, -0.1);
      g.advance(0.02);
      return { calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, shown: g.dogObjs.filter((d) => d.root.visible).length };
    };
    const yard = measure(0, 14, 0);
    const bath = measure(-10.2, -8.8, 0);
    return { missing, tris: Math.round(tris / g.dogObjs.length), meshes: Math.round(meshes / g.dogObjs.length), outfits, coats: coats.size, music, yard, bath };
  });
  check('每隻狗都有動畫要用的全部節點', r.missing.length === 0, r.missing.join(' '));
  check('低面數：每隻狗不到 3000 個三角形、20 個網格以內', r.tris < 3000 && r.meshes <= 20, `${r.tris} 個三角形／${r.meshes} 個網格`);
  check(
    '活動有對應的裝扮（墨鏡金鍊、耳機）',
    (!r.outfits.sun || r.outfits.sun === 'rich') && (!r.outfits.music || r.outfits.music === 'music') && (!r.outfits.cook || r.outfits.cook === 'cook') && (!r.outfits.read || r.outfits.read === 'read'),
    JSON.stringify(r.outfits),
  );
  if (r.music) check('聽音樂的狗循環動作是 music', r.music.clip === 'music', r.music.clip);
  check('場上有不只一種毛色', r.coats >= 2, `${r.coats} 種`);
  check('整個畫面：draw call 300 以內、三角形 13 萬以內', r.yard.calls > 0 && r.yard.calls <= 300 && r.yard.tris <= 130000, `${r.yard.calls} 次／${r.yard.tris} 個三角形`);
  check('隔著牆完全看不到的狗不畫', r.bath.shown < r.yard.shown && r.bath.shown <= 6 && r.bath.calls < 140, `院子 ${r.yard.shown} 隻，浴室 ${r.bath.shown} 隻（${r.bath.calls} 次）`);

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
