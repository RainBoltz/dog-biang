import * as THREE from 'three';
import { artClipOf, artEvents, attachDogs, updateArt } from './dog_view';
import { loadParams, type Params } from './config';
import { ACTIVITY_LABEL, Dog, type DogState } from './dog';
import { Emotes } from './fx';
import { Hand } from './hand';
import { ShoutDetector } from './shout_detector.js';
import { Sfx, type SfxName } from './sounds';
import { World, type ActivityKind, type Spot } from './world';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

let params: Params;
const world = new World();

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
// 一幀畫兩次（場景、手），所以自己清畫面、自己歸零統計
renderer.autoClear = false;
renderer.info.autoReset = false;
$('app').appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 160);
const hand = new Hand();
const EYE_HEIGHT = 1.6;
const PLAYER_RADIUS = 0.3;
const player = new THREE.Vector3(0, 0, 12.5);
let yaw = 0;
let pitch = -0.05;

/** 除錯用：把時鐘往前撥（秒）。正常遊玩時永遠是 0。 */
let clockSkew = 0;
const nowS = () => performance.now() / 1000 + clockSkew;

/** 直向時暫停。 */
let portrait = false;
let joyPointer: number | null = null;
let lookPointer: number | null = null;
let joyX0 = 0;
let joyY0 = 0;
let joyX = 0;
let joyY = 0;

function onResize() {
  const vv = window.visualViewport;
  const w = vv ? vv.width : window.innerWidth;
  const h = vv ? vv.height : window.innerHeight;
  renderer.setSize(w, h, true);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  hand.resize(w / h);
  const isPortrait = h > w;
  $('rotate').style.display = isPortrait ? 'flex' : 'none';
  if (isPortrait !== portrait) {
    // 暫停時放開搖桿和視角
    portrait = isPortrait;
    joyPointer = lookPointer = null;
    joyX = joyY = 0;
    $('joy').style.display = 'none';
  }
}
window.addEventListener('resize', onResize);
window.visualViewport?.addEventListener('resize', onResize);
onResize();

// ── 輸入 ────────────────────────────────────────────────

const joyEl = $('joy');
const knobEl = $('knob');
let lookX = 0;
let lookY = 0;
/** 搖桿半徑（px）。 */
const JOY_RADIUS = 55;
const keys = new Set<string>();
const canvas = renderer.domElement;

canvas.addEventListener('pointerdown', (e) => {
  if (phase !== 'play') return;
  const half = window.innerWidth / 2;
  if (e.clientX < half && joyPointer === null) {
    // 左半邊：動態浮動搖桿，手指按下的位置就是中心
    joyPointer = e.pointerId;
    joyX0 = e.clientX;
    joyY0 = e.clientY;
    joyX = joyY = 0;
    joyEl.style.display = 'block';
    joyEl.style.left = joyX0 + 'px';
    joyEl.style.top = joyY0 + 'px';
    knobEl.style.left = '55px';
    knobEl.style.top = '55px';
  } else if (e.clientX >= half && lookPointer === null) {
    lookPointer = e.pointerId;
    lookX = e.clientX;
    lookY = e.clientY;
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId === joyPointer) {
    let dx = e.clientX - joyX0;
    let dy = e.clientY - joyY0;
    const d = Math.hypot(dx, dy);
    if (d > JOY_RADIUS) {
      dx *= JOY_RADIUS / d;
      dy *= JOY_RADIUS / d;
    }
    joyX = dx / JOY_RADIUS;
    joyY = dy / JOY_RADIUS;
    knobEl.style.left = 55 + dx + 'px';
    knobEl.style.top = 55 + dy + 'px';
  } else if (e.pointerId === lookPointer) {
    // 右半邊滑動瞄準：固定比例，不加加速、不做平滑、不做慣性
    const dx = e.clientX - lookX;
    const dy = e.clientY - lookY;
    lookX = e.clientX;
    lookY = e.clientY;
    yaw -= THREE.MathUtils.degToRad(dx * params.look_sensitivity_x_deg_per_px);
    pitch -= THREE.MathUtils.degToRad(dy * params.look_sensitivity_y_deg_per_px);
    const lim = THREE.MathUtils.degToRad(params.pitch_limit_deg);
    pitch = Math.max(-lim, Math.min(lim, pitch));
  }
});

const onPointerEnd = (e: PointerEvent) => {
  if (e.pointerId === joyPointer) {
    joyPointer = null;
    joyX = joyY = 0;
    joyEl.style.display = 'none';
  }
  if (e.pointerId === lookPointer) lookPointer = null;
};
canvas.addEventListener('pointerup', onPointerEnd);
canvas.addEventListener('pointercancel', onPointerEnd);
window.addEventListener('keydown', (e) => keys.add(e.code));
window.addEventListener('keyup', (e) => keys.delete(e.code));
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

// ── 回合狀態 ─────────────────────────────────────────────

type Phase = 'menu' | 'calib' | 'play' | 'done';
let phase: Phase = 'menu';
let dogs: Dog[] = [];
let timeLeft = 180;
let elapsed = 0;
let score = 0;
let shouts = 0;
let misses = 0;
let detector: ShoutDetector;

const sfx = new Sfx();
camera.add(sfx.listener);
void sfx.load();
let micOn = false;

const emotes = new Emotes(world.scene);

const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

function shuffle<T>(list: T[]) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// ── HUD 小工具 ───────────────────────────────────────────

const flashEl = $('flash');
let flashT = 0;
/** 畫面中間閃一句話，下面可以加一行小字。 */
function flash(text: string, color: string, sub = '') {
  flashEl.textContent = text;
  if (sub) {
    const small = document.createElement('small');
    small.textContent = sub;
    flashEl.appendChild(small);
  }
  flashEl.style.color = color;
  flashEl.style.opacity = '1';
  flashT = 0.8;
}

const toastEl = $('toast');
let toastT = 0;
function toast(text: string) {
  toastEl.textContent = text;
  toastEl.style.opacity = '1';
  toastT = 2.2;
}

/** 重新觸發一個 CSS 動畫。 */
function retrigger(el: HTMLElement, cls: string) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

const ringEl = $('ring');
function shockwave(hit: boolean) {
  if (!params.hit_effects) return;
  ringEl.classList.toggle('miss', !hit);
  retrigger(ringEl, 'go');
}

// ── 狗的聲音和畫面提示 ───────────────────────────────────

type LoopAudio = THREE.PositionalAudio & { __name?: string };
const loops = new Map<number, LoopAudio>();

interface Cue {
  state: DogState;
  peeking: number;
  /** 下一個 Zzz 或音符還要多久。 */
  tick: number;
  /** 上一幀循環動作播到第幾秒。 */
  loopT: number;
}
const cues = new Map<number, Cue>();

function playAt(dog: Dog, name: SfxName, volume: number) {
  sfx.positional(name, dog.root, false, volume)?.play();
}

/** 聽音樂、曬太陽、躲貓貓沒有各自的循環音效。 */
const ACTIVITY_LOOP: Partial<Record<ActivityKind, SfxName>> = {
  cook: 'dog_cook_loop',
  toilet: 'dog_toilet_loop',
  read: 'dog_read_loop',
  sleep: 'dog_sleep_loop',
  tv: 'dog_tv_loop',
  toy: 'dog_toy_loop',
};
/** 同時最多讓最近的 2 隻狗發出循環聲，超過 14 m 的不出聲。 */
const MAX_LOOPS = 2;
const LOOP_RANGE_M = 14;

/** 循環動作播到某個時間點時，狗會說的話。 */
const LOOP_LINES: Record<string, [number, string][]> = {
  toilet: [
    [0.7, '嗯～～'],
    [2.9, '呼～'],
  ],
  tv: [[3.1, '哈哈哈']],
};
const FALL_LINES = ['嗚…', '啊嗚～', '暈…', '汪嗚…'];

function distToPlayer(d: Dog) {
  return Math.hypot(d.pos.x - player.x, d.pos.z - player.z);
}

function updateDogCues(dt: number) {
  const wants: { d: Dog; want: SfxName; dist: number }[] = [];
  for (const d of dogs) {
    let c = cues.get(d.id);
    if (!c) cues.set(d.id, (c = { state: d.state, peeking: 0, tick: Math.random() * 1.5, loopT: 0 }));
    const dist = distToPlayer(d);

    // 狀態改變的那一刻
    if (c.state !== d.state) {
      if (d.state === 'flee' && c.state === 'fake') {
        playAt(d, 'dog_fake_creep', 0.6);
        emotes.pop(d, 'dust', 1.1, 0.7);
        emotes.say(d, '溜～');
        // 靜音時聽不到爬走的聲音，用一行字提示（不說是哪一隻）
        if (dist <= LOOP_RANGE_M) toast('💨 有狗偷偷溜走了…');
      } else if (d.state === 'flee' && c.state === 'idle') {
        emotes.pop(d, 'alert', 0.9, 0.62);
      }
      c.state = d.state;
    }
    if (d.state === 'fake' && c.peeking <= 0 && d.peeking > 0) {
      playAt(d, 'dog_fake_peek', 0.35);
      emotes.pop(d, 'eyes', Math.min(0.9, d.peekLen), 0.34);
    }
    c.peeking = d.peeking;
    // 真昏迷和裝昏迷頭上都是一樣的星星
    emotes.hold(d, d.isDown ? 'stars' : d.state === 'pant' ? 'sweat' : null);

    // 活動中的小提示
    const art = artClipOf(d);
    const doing = art ? art.clip : d.state === 'idle' && !d.displaced ? d.activity : '';
    if (doing === 'sleep' || doing === 'music') {
      c.tick -= dt;
      if (c.tick <= 0) {
        c.tick = doing === 'sleep' ? 1.6 : 1.1;
        emotes.pop(d, doing === 'sleep' ? 'zzz' : 'note', 1.4, 0.36);
      }
    }
    const lines = art ? LOOP_LINES[art.clip] : undefined;
    if (art && lines) {
      for (const [t, text] of lines) {
        if (c.loopT < t && art.time >= t) emotes.say(d, text, 1.1);
      }
      c.loopT = art.time;
    } else {
      c.loopT = 0;
    }

    // 循環音效
    let want: SfxName | undefined;
    if (d.state === 'idle') want = d.displaced ? undefined : ACTIVITY_LOOP[d.activity];
    else if (d.state === 'flee') want = d.holdT > 0 ? undefined : 'dog_flee_steps_loop';
    else if (d.state === 'pant') want = 'dog_pant_loop';
    if (want && dist <= LOOP_RANGE_M) wants.push({ d, want, dist });
    else stopLoop(d.id);
  }
  wants.sort((a, b) => a.dist - b.dist);
  wants.forEach((w, i) => {
    if (i >= MAX_LOOPS) {
      stopLoop(w.d.id);
      return;
    }
    const volume = w.d.state === 'idle' ? 0.32 : 0.5;
    const cur = loops.get(w.d.id);
    if (cur && cur.__name === w.want) {
      cur.setVolume(volume);
    } else {
      stopLoop(w.d.id);
      if (sfx.ready) {
        const a = sfx.positional(w.want, w.d.root, true, volume) as LoopAudio | null;
        if (a) {
          a.__name = w.want;
          a.play();
          loops.set(w.d.id, a);
        }
      }
    }
  });
}

artEvents.onFidget = (dog, kind) => {
  if (kind === 'sneeze' && phase === 'play') emotes.say(dog, '哈啾！', 0.9);
};

function stopLoop(id: number) {
  const a = loops.get(id);
  if (!a) return;
  try {
    if (a.isPlaying) a.stop();
  } catch {
    // 已經停了
  }
  a.parent?.remove(a);
  loops.delete(id);
}

function stopAllLoops() {
  for (const id of [...loops.keys()]) stopLoop(id);
}

// ── 回合 ────────────────────────────────────────────────

/**
 * 每局從 13 個活動點裡隨機抽 dog_count 個。
 * 同一種角色（活動）最多 max_same_role_per_match 隻。
 */
function pickSpots(): Spot[] {
  const cap = params.max_same_role_per_match ?? Infinity;
  const pool = shuffle([...world.spots]);
  const picked: Spot[] = [];
  const count = new Map<ActivityKind, number>();
  const take = (s: Spot) => {
    picked.push(s);
    count.set(s.kind, (count.get(s.kind) ?? 0) + 1);
  };
  for (const s of pool) {
    if (picked.length >= params.dog_count) break;
    if (picked.includes(s) || (count.get(s.kind) ?? 0) >= cap) continue;
    take(s);
  }
  // 上限設得太小湊不滿時，剩下的不管上限
  for (const s of pool) {
    if (picked.length >= params.dog_count) break;
    if (!picked.includes(s)) take(s);
  }
  return shuffle(picked);
}

function startRound() {
  stopAllLoops();
  cues.clear();
  emotes.clear();
  emotes.enabled = params.emotes;
  for (const d of dogs) world.scene.remove(d.root);
  dogs = [];

  pickSpots().forEach((spot, i) => {
    const d = new Dog(i, spot, world);
    dogs.push(d);
    world.scene.add(d.root);
  });
  // 固定 fake_count 隻會裝昏迷，開局隨機指定
  shuffle(dogs.map((_, i) => i))
    .slice(0, params.fake_count)
    .forEach((i) => (dogs[i].faker = true));

  attachDogs(world, dogs, params);

  player.set(0, 0, 12.5);
  yaw = 0;
  pitch = -0.05;
  timeLeft = params.match_length_s;
  elapsed = score = shouts = misses = 0;
  shownScore = shownKo = -1;
  phase = 'play';
  lastFireT = -Infinity;
  flashEl.style.opacity = '0';
  toastEl.style.opacity = '0';
  flashT = toastT = 0;
  $('result').style.display = 'none';
  $('fire').style.display = params.backup_fire_button ? 'block' : 'none';
  $('mic').textContent = micOn ? '🎤 喊兩聲「ㄅㄧㄤˋㄅㄧㄤˋ」' : '按鈕開槍模式';
  $('micDots').style.display = micOn ? 'flex' : 'none';
}

function koCount() {
  return dogs.filter((d) => d.state === 'ko').length;
}

function updateScore() {
  score = Math.max(0, koCount() * params.score_per_ko - misses * params.score_miss_penalty);
}

// ── 開槍與命中 ───────────────────────────────────────────

let lastFireT = -Infinity;
/** 這一槍倒下的狗的位置，用來通知目擊的同伴。 */
const falls: { x: number; z: number; by: number }[] = [];
const aim = new THREE.Vector3();

/** 把相機放到玩家的眼睛。 */
function placeCamera() {
  camera.position.set(player.x, EYE_HEIGHT, player.z);
  camera.rotation.set(0, 0, 0);
  camera.rotateY(yaw);
  camera.rotateX(pitch);
}

const eye = new THREE.Vector3();
const lookDir = new THREE.Vector3();
const headAt = new THREE.Vector3();
const segV = new THREE.Vector3();
const segW = new THREE.Vector3();
/** 準心直接壓在身體上（不是靠瞄準輔助）的半徑。 */
const DIRECT_HIT_M = 0.3;

/**
 * 準心對到哪一隻狗。一槍只打一隻。
 *
 * 把狗當成「肚子到頭頂」的一根棒子：準心那條線離棒子 aim_radius_m 以內，或偏不到 aim_assist_deg 度，
 * 而且在命中距離內、看得到牠的肚子或頭，就算對到。好幾隻都符合時，準心直接壓著的優先（取最近的），
 * 其次是偏得最少的。
 *
 * withKo：已經真昏迷的也算（準心變色用——不然準心會洩漏誰是裝的）。
 */
function dogUnderCrosshair(withKo: boolean): Dog | null {
  placeCamera();
  camera.updateMatrixWorld();
  camera.getWorldDirection(lookDir);
  eye.copy(camera.position);
  const assist = Math.tan(THREE.MathUtils.degToRad(params.aim_assist_deg));
  let best: Dog | null = null;
  let bestScore = Infinity;
  for (const d of dogs) {
    if (!withKo && d.state === 'ko') continue;
    d.aimPoint(aim);
    if (Math.hypot(aim.x - eye.x, aim.z - eye.z) > params.hit_distance_m) continue;
    d.headPoint(headAt);
    // 射線 eye + t·lookDir 和線段 aim→headAt 最接近的兩個點
    segV.subVectors(headAt, aim);
    segW.subVectors(eye, aim);
    const B = lookDir.dot(segV);
    const C = segV.lengthSq();
    const D = lookDir.dot(segW);
    const E = segV.dot(segW);
    const denom = C - B * B;
    let sSeg = denom > 1e-8 ? THREE.MathUtils.clamp((E - B * D) / denom, 0, 1) : 0;
    let t = Math.max(0, B * sSeg - D);
    if (C > 1e-8) sSeg = THREE.MathUtils.clamp((B * t + E) / C, 0, 1);
    t = Math.max(0, B * sSeg - D);
    if (t < 0.15) continue; // 在背後
    const miss = segW
      .copy(lookDir)
      .multiplyScalar(t)
      .add(eye)
      .sub(segV.multiplyScalar(sSeg).add(aim))
      .length();
    if (miss > Math.max(params.aim_radius_m, t * assist)) continue;
    // 肚子和頭都被牆或家具擋住就打不到
    if (world.sightBlocked(eye.x, eye.y, eye.z, aim.x, aim.y, aim.z) && world.sightBlocked(eye.x, eye.y, eye.z, headAt.x, headAt.y, headAt.z)) continue;
    const score = miss <= DIRECT_HIT_M ? t * 1e-3 : 1 + miss / t;
    if (score < bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

/** 喊聲、備用按鈕、空白鍵共用。回傳有沒有真的開槍（冷卻中不算）。 */
function fire() {
  if (phase !== 'play' || portrait) return false;
  const now = nowS();
  // 冷卻中的輸入不算開槍，也不算空喊
  if (now - lastFireT < params.shout_cooldown_s) return false;
  lastFireT = now;
  shouts++;
  if (params.hand) hand.fire();

  let hits = 0;
  let caught = 0;
  // 準心對到的那一隻（已經真昏迷的不算目標）
  const d = dogUnderCrosshair(false);
  if (d) {
    const wasFaking = d.state === 'fake';
    const r = d.hit();
    if (r !== 'none') {
      hits++;
      falls.push({ x: d.pos.x, z: d.pos.z, by: d.id });
      if (r === 'ko') playAt(d, 'dog_ko', 1);
      if (r === 'fake') playAt(d, 'dog_fake_hit', 1);
      if (wasFaking) {
        caught++;
        emotes.say(d, '被發現了…', 1.4);
      } else {
        // 真昏迷和裝昏迷倒下時看起來一樣
        emotes.say(d, pick(FALL_LINES), 1.1);
      }
    }
  }
  notifyWitnesses();

  const before = score;
  if (hits === 0) misses++; // 沒打中才是空喊
  updateScore();
  if (hits === 0) {
    flash('ㄅㄧㄤˋ… 沒打中', '#ff8a80', score < before ? `${score - before} 分` : '');
    sfx.play('biang_miss', 0.8);
  } else {
    flash('ㄅㄧㄤˋㄅㄧㄤˋ！', '#ffe066', caught ? '抓到裝昏迷的！' : '');
    sfx.biang();
  }
  shockwave(hits > 0);
  if (koCount() === dogs.length) endRound(true);
  return true;
}

/** 看到同伴倒下（真昏迷或裝昏迷）的狗會被嚇到。 */
function notifyWitnesses() {
  for (const f of falls) {
    for (const d of dogs) {
      if (d.id !== f.by && d.witnesses(f.x, f.z, params)) d.panic(params);
    }
  }
  falls.length = 0;
}

const fireEl = $('fire');
fireEl.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  e.preventDefault();
  fire();
  detector.noteExternalFire();
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && phase === 'play' && !e.repeat) {
    fire();
    detector.noteExternalFire();
  }
});

// ── 麥克風提示 ───────────────────────────────────────────

const micDots = Array.from($('micDots').querySelectorAll('i'));
const micLevelBar = $('micLevel').firstElementChild as HTMLElement;
/** 聽到第一聲之後，還要亮多久。 */
let heardT = 0;

function setDots(n: number) {
  micDots.forEach((el, i) => el.classList.toggle('on', i < n));
}

// ── 結算 ────────────────────────────────────────────────

const BEST_KEY = 'dog-biang-best';

function readBest() {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value: number) {
  try {
    localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // 無痕模式之類的情況存不了，就算了
  }
}

const ACTIVITY_ICON: Record<ActivityKind, string> = {
  cook: '🍳',
  toilet: '🚽',
  read: '📖',
  sleep: '💤',
  tv: '📺',
  toy: '🧸',
  sun: '😎',
  music: '🎧',
  peek: '🙈',
};

function rankTitle(ko: number, total: number, allDown: boolean) {
  if (allDown) return timeLeft >= 60 ? '傳說中的ㄅㄧㄤˋ王' : '全員昏迷達人';
  const r = total ? ko / total : 0;
  if (r >= 0.75) return 'ㄅㄧㄤˋ術高手';
  if (r >= 0.5) return '聲音有傳出去';
  if (r >= 0.25) return '喉嚨還沒開';
  return ko > 0 ? '狗狗覺得你很吵' : '狗狗都在偷笑';
}

function endRound(allDown: boolean) {
  phase = 'done';
  flashEl.style.opacity = '0';
  toastEl.style.opacity = '0';
  flashT = toastT = 0;
  updateScore();
  let bonus = 0;
  if (allDown) {
    // 全部真昏迷提早結束：剩下的整秒數每秒加分
    bonus = Math.floor(timeLeft) * params.score_time_bonus_per_s;
    score += bonus;
  }
  const ko = koCount();
  $('resultTitle').textContent = allDown ? '全部昏迷！' : '時間到！';
  $('rank').textContent = rankTitle(ko, dogs.length, allDown);
  $('finalScore').textContent = `${score} 分`;
  $('resultDetail').textContent =
    `真昏迷 ${ko}/${dogs.length} 隻・喊了 ${shouts} 次・空喊 ${misses} 次・用時 ${Math.round(elapsed)} 秒` +
    (bonus ? `・時間加分 +${bonus}` : '');

  // 每隻狗的下場
  const roster = $('roster');
  roster.replaceChildren();
  for (const d of dogs) {
    const chip = document.createElement('span');
    let status = '沒喊到';
    if (d.state === 'ko') {
      status = d.fooledOnce ? '昏迷（裝過）' : '昏迷';
      chip.className = 'ko';
    } else if (d.fooledOnce) {
      status = '騙過你';
      chip.className = 'tricked';
    }
    chip.textContent = `${ACTIVITY_ICON[d.activity]} ${status}`;
    chip.title = ACTIVITY_LABEL[d.activity];
    roster.appendChild(chip);
  }

  const best = readBest();
  if (score > best) saveBest(score);
  $('best').textContent = score > best && score > 0 ? '🎉 新紀錄！' : best > 0 ? `最高紀錄 ${best} 分` : '';

  $('result').style.display = 'flex';
  sfx.play('round_end', 0.9);
  stopAllLoops();
  fireEl.style.display = 'none';
}

// ── 開始畫面與校正 ───────────────────────────────────────

/** 開始畫面上的數字跟著參數走。 */
function fillIntro() {
  const m = params.match_length_s / 60;
  $('introTime').textContent = Number.isInteger(m) ? `${m} 分鐘` : `${params.match_length_s} 秒`;
  $('introDogs').textContent = String(params.dog_count);
  $('introFakes').textContent = String(params.fake_count);
}

$('btnMic').addEventListener('click', async () => {
  // start() 必須在點擊的處理函式裡呼叫（iPhone Safari 的限制）
  sfx.resume();
  let ok = false;
  try {
    await detector.start();
    ok = true;
  } catch {
    ok = false;
  }
  micOn = ok;
  $('start').style.display = 'none';
  if (ok) {
    detector.beginCalibration();
    $('calib').style.display = 'flex';
    phase = 'calib';
  } else {
    // 麥克風失敗就改用按鈕
    startRound();
    $('mic').textContent = '麥克風無法使用，改用按鈕';
  }
});

$('btnNoMic').addEventListener('click', () => {
  sfx.resume();
  micOn = false;
  $('start').style.display = 'none';
  startRound();
});

function finishCalibration() {
  if (phase !== 'calib') return;
  $('calib').style.display = 'none';
  startRound();
}

$('btnSkipCalib').addEventListener('click', () => {
  detector.skipCalibration();
  finishCalibration();
});
$('btnAgain').addEventListener('click', () => startRound());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    joyPointer = lookPointer = null;
    joyX = joyY = 0;
    joyEl.style.display = 'none';
  }
});

// ── 主迴圈 ───────────────────────────────────────────────

const crossEl = $('cross');
/** 這一幀玩家走多快（0–1），手的晃動用。 */
let moveAmount = 0;
let prevYaw = 0;
let prevPitch = 0;
const timeEl = $('time');
const koEl = $('ko');
const scoreEl = $('score');
let shownScore = -1;
let shownKo = -1;

/** 遊戲往前走 dt 秒。 */
function step(dt: number) {
  if (phase === 'play') {
    elapsed += dt;
    timeLeft -= dt;
    if (timeLeft <= 0) {
      timeLeft = 0;
      endRound(false);
    }
  }

  if (phase === 'play') {
    let mx = joyX;
    let my = joyY;
    if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    if (keys.has('KeyQ')) yaw += dt * 1.5;
    if (keys.has('KeyE')) yaw -= dt * 1.5;

    const mag = Math.hypot(mx, my);
    if (mag > params.joystick_deadzone_ratio) {
      // 推出超過死區才開始移動，推到底是全速
      const k = Math.min(1, (mag - params.joystick_deadzone_ratio) / (1 - params.joystick_deadzone_ratio));
      const nx = mx / mag;
      const ny = my / mag;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const dist = params.player_speed_mps * k * dt;
      player.x += (fx * -ny + rx * nx) * dist;
      player.z += (fz * -ny + rz * nx) * dist;
      world.resolve(player, PLAYER_RADIUS);
    }

    for (const d of dogs) d.update(dt, player, yaw, params);
    updateArt(dt);
    updateDogCues(dt);
    emotes.update(dt);
    // 準心對到狗就變色（真昏迷的也會變，不然會洩漏誰是裝的）
    crossEl.classList.toggle('on', dogUnderCrosshair(true) !== null);
    moveAmount = mag > params.joystick_deadzone_ratio ? Math.min(1, mag) : 0;

    flashT -= dt;
    if (flashT <= 0) flashEl.style.opacity = '0';
    toastT -= dt;
    if (toastT <= 0) toastEl.style.opacity = '0';
    heardT -= dt;
    if (heardT <= 0) setDots(0);
    fireEl.classList.toggle('cool', nowS() - lastFireT < params.shout_cooldown_s);

    const m = Math.floor(timeLeft / 60);
    const s = Math.ceil(timeLeft % 60);
    timeEl.textContent = s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
    // 最後 30 秒變色，最後 10 秒跳動
    timeEl.classList.toggle('warn', timeLeft <= 30 && timeLeft > 10);
    timeEl.classList.toggle('urgent', timeLeft <= 10);
    const ko = koCount();
    if (ko !== shownKo) {
      koEl.textContent = `昏迷 ${ko}/${dogs.length}`;
      if (shownKo >= 0) retrigger(koEl, 'bump');
      shownKo = ko;
    }
    if (score !== shownScore) {
      scoreEl.textContent = `${score} 分`;
      if (shownScore >= 0 && score > shownScore) retrigger(scoreEl, 'bump');
      shownScore = score;
    }
  } else {
    // 選單和結算畫面後面：狗不動腦，但動作繼續播
    for (const d of dogs) d.update(0, player, yaw, params);
    updateArt(dt);
    emotes.update(dt);
    moveAmount = 0;
  }
  world.house.update(dt);
  if (dt > 0) {
    hand.update(dt, {
      visible: phase === 'play' && params.hand,
      move: moveAmount,
      yawRate: (yaw - prevYaw) / dt,
      pitchRate: (pitch - prevPitch) / dt,
    });
  }
  prevYaw = yaw;
  prevPitch = pitch;
}

/** 除錯用：不用玩家的眼睛，改從別的地方看（俯視圖、截圖）。 */
let debugCamera: THREE.Camera | null = null;

/** 狗身上取幾個點：只要有一個點沒被牆擋住，就要畫牠。 */
const CULL_OFFSETS = [
  [0, 0],
  [0.5, 0],
  [-0.5, 0],
  [0, 0.5],
  [0, -0.5],
];

/** 隔著牆、完全看不到的狗不用畫（20 隻狗全畫的話，手機上的 draw call 太多）。 */
function cullDogs() {
  const e = camera.position;
  for (const d of dogs) {
    let seen = debugCamera !== null;
    for (let i = 0; i < CULL_OFFSETS.length && !seen; i++) {
      seen = !world.behindWall(e.x, e.z, d.pos.x + CULL_OFFSETS[i][0], d.pos.z + CULL_OFFSETS[i][1]);
    }
    d.root.visible = seen;
  }
}

function render() {
  $('hud').style.visibility = phase === 'play' ? 'visible' : 'hidden';
  placeCamera();
  cullDogs();
  renderer.info.reset();
  renderer.clear();
  renderer.render(world.scene, debugCamera ?? camera);
  if (!debugCamera) hand.render(renderer);
}

let lastT = performance.now();
/** 除錯用：停住自動前進，改用 __game.advance() 一步一步走。 */
let debugPaused = false;

function frame(t: number) {
  requestAnimationFrame(frame);
  // 直向時 dt 為 0，等於暫停
  const dt = portrait || debugPaused ? 0 : Math.min(0.05, (t - lastT) / 1000);
  lastT = t;
  step(dt);
  render();
}

// ── 除錯介面 ─────────────────────────────────────────────

(window as unknown as { __game: unknown }).__game = {
  fire: () => {
    fire();
  },
  shoot: fire,
  startRound,
  world,
  camera,
  renderer,
  THREE,
  get phase() {
    return phase;
  },
  get dogs() {
    return dogs.map((d) => ({ id: d.id, state: d.state, faker: d.faker, activity: d.activity, x: d.pos.x, z: d.pos.z }));
  },
  /** 真正的 Dog 物件，測試用。 */
  get dogObjs() {
    return dogs;
  },
  get score() {
    return score;
  },
  get shouts() {
    return shouts;
  },
  get misses() {
    return misses;
  },
  get timeLeft() {
    return timeLeft;
  },
  set timeLeft(v: number) {
    timeLeft = v;
  },
  get player() {
    return { x: player.x, z: player.z, yaw, pitch };
  },
  get params() {
    return params;
  },
  get portrait() {
    return portrait;
  },
  setView(x: number, z: number, newYaw: number, newPitch?: number) {
    player.set(x, 0, z);
    yaw = newYaw;
    if (typeof newPitch === 'number') pitch = newPitch;
  },
  hand,
  /** 準心現在對到哪一隻（沒有就是 null）。已經真昏迷的也算，跟準心變色一樣。 */
  get target() {
    return dogUnderCrosshair(true)?.id ?? null;
  },
  /** 現在開槍會打中哪一隻（沒有就是 null）。已經真昏迷的不算。 */
  get aimed() {
    return dogUnderCrosshair(false)?.id ?? null;
  },
  /** 站在 (x, z) 把準心對準一隻狗。 */
  aimAt(d: Dog, x = player.x, z = player.z) {
    d.aimPoint(aim);
    d.headPoint(headAt);
    aim.lerp(headAt, 0.35);
    player.set(x, 0, z);
    yaw = Math.atan2(-(aim.x - x), -(aim.z - z));
    pitch = Math.atan2(aim.y - EYE_HEIGHT, Math.hypot(aim.x - x, aim.z - z));
  },
  /** 從任意位置看場景；不給參數就回到玩家的眼睛。roof = false 時把屋頂掀開。 */
  viewFrom(pos?: [number, number, number], lookAt?: [number, number, number], fov = 60, roof = true) {
    world.house.top.visible = roof;
    if (!pos || !lookAt) {
      debugCamera = null;
      world.house.top.visible = true;
      return;
    }
    const c = new THREE.PerspectiveCamera(fov, camera.aspect, 0.1, 400);
    c.position.set(...pos);
    c.up.set(0, Math.abs(pos[0] - lookAt[0]) + Math.abs(pos[2] - lookAt[2]) < 1e-3 ? 0 : 1, Math.abs(pos[0] - lookAt[0]) + Math.abs(pos[2] - lookAt[2]) < 1e-3 ? -1 : 0);
    c.lookAt(...lookAt);
    debugCamera = c;
  },
  /** 停住或恢復自動前進。 */
  pause(on = true) {
    debugPaused = on;
  },
  /** 不管實際時間，直接讓遊戲前進幾秒（固定每步 1/60 秒）。直向暫停時不會動。 */
  advance(seconds: number) {
    const h = 1 / 60;
    for (let left = seconds; left > 1e-9; left -= h) {
      const dt = portrait ? 0 : Math.min(h, left);
      clockSkew += dt;
      step(dt);
    }
    render();
  },
};

void loadParams().then((p) => {
  params = p;
  detector = new ShoutDetector({
    params: p,
    onFire: () => {
      if (phase === 'play' && fire()) {
        setDots(2);
        heardT = 0.35;
      }
    },
    onOnset: () => {
      if (phase !== 'play') return;
      // 第一聲亮一顆，接著的第二聲亮兩顆
      if (heardT <= 0 && params.hand) hand.cock();
      setDots(heardT > 0 ? 2 : 1);
      heardT = p.shout_double_max_gap_s + 0.1;
    },
    onLevel: (db, thresholdDb) => {
      const width = Math.max(0, Math.min(100, (db + 70) * 1.4)) + '%';
      if (phase === 'calib') {
        $('meterBar').style.width = width;
      } else if (phase === 'play') {
        micLevelBar.style.width = width;
        micLevelBar.classList.toggle('loud', db > thresholdDb);
      }
    },
    onCalibration: (e) => {
      $('calibText').textContent = e.message || '';
      if (e.phase === 'done') setTimeout(finishCalibration, 700);
    },
  });
  fillIntro();
  // 先在選單後面跑一次開局，當作開始畫面的背景
  startRound();
  phase = 'menu';
  fireEl.style.display = 'none';
  requestAnimationFrame(frame);
});
