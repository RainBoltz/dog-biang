import * as THREE from 'three';
import { ART_SHOWCASE, loadArt, updateArt } from './art_preview';
import { loadParams, type Params } from './config';
import { Dog } from './dog';
import { ShoutDetector } from './shout_detector.js';
import { Sfx, type SfxName } from './sounds';
import { World, type ActivityKind } from './world';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

let params: Params;
const world = new World();

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
$('app').appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 120);
const EYE_HEIGHT = 1.6;
const PLAYER_RADIUS = 0.3;
const player = new THREE.Vector3(0, 0, 12.5);
let yaw = 0;
let pitch = -0.05;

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

// ── 狗的聲音 ─────────────────────────────────────────────

type LoopAudio = THREE.PositionalAudio & { __name?: string };
const loops = new Map<number, LoopAudio>();
const prevStates = new Map<number, string>();
const prevPeeking = new Map<number, number>();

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

function updateDogSounds() {
  const wants: { d: Dog; want: SfxName; dist: number }[] = [];
  for (const d of dogs) {
    if (prevStates.get(d.id) === 'fake' && d.state === 'flee') playAt(d, 'dog_fake_creep', 0.6);
    if (d.state === 'fake' && (prevPeeking.get(d.id) ?? 0) <= 0 && d.peeking > 0) playAt(d, 'dog_fake_peek', 0.35);
    prevPeeking.set(d.id, d.peeking);
    prevStates.set(d.id, d.state);

    let want: SfxName | undefined;
    if (d.state === 'idle') want = ACTIVITY_LOOP[d.activity];
    else if (d.state === 'flee') want = 'dog_flee_steps_loop';
    else if (d.state === 'pant') want = 'dog_pant_loop';
    const dist = Math.hypot(d.pos.x - player.x, d.pos.z - player.z);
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
  for (const a of loops.values()) {
    try {
      if (a.isPlaying) a.stop();
    } catch {
      // 已經停了
    }
  }
  loops.clear();
}

// ── 回合 ────────────────────────────────────────────────

function startRound() {
  stopAllLoops();
  prevStates.clear();
  prevPeeking.clear();
  for (const d of dogs) world.scene.remove(d.root);
  dogs = [];

  // 每局從 13 個活動點裡隨機抽 dog_count 個
  const picked = [...world.spots].sort(() => Math.random() - 0.5).slice(0, params.dog_count);
  if (ART_SHOWCASE) {
    // ?art=1：保證放入曬太陽、聽音樂、躲貓貓
    for (const kind of ['sun', 'music', 'peek'] as const) {
      if (picked.some((s) => s.kind === kind)) continue;
      const spot = world.spots.find((s) => s.kind === kind);
      if (!spot) continue;
      const i = picked.findIndex((s) => s.kind !== 'sun' && s.kind !== 'music' && s.kind !== 'peek');
      if (i >= 0) picked[i] = spot;
    }
  }
  picked.forEach((spot, i) => {
    const d = new Dog(i, spot, world);
    dogs.push(d);
    world.scene.add(d.root);
  });
  // 固定 fake_count 隻會裝昏迷，開局隨機指定
  dogs
    .map((_, i) => i)
    .sort(() => Math.random() - 0.5)
    .slice(0, params.fake_count)
    .forEach((i) => (dogs[i].faker = true));

  void loadArt(world, dogs);

  player.set(0, 0, 12.5);
  yaw = 0;
  pitch = -0.05;
  timeLeft = params.match_length_s;
  elapsed = score = shouts = misses = 0;
  phase = 'play';
  lastFireT = -Infinity;
  $('result').style.display = 'none';
  $('fire').style.display = params.backup_fire_button ? 'block' : 'none';
  $('mic').textContent = micOn ? '🎤 麥克風開啟：喊兩聲「ㄅㄧㄤˋㄅㄧㄤˋ」' : '按鈕開槍模式';
}

function koCount() {
  return dogs.filter((d) => d.state === 'ko').length;
}

function updateScore() {
  score = Math.max(0, koCount() * params.score_per_ko - misses * params.score_miss_penalty);
}

const flashEl = $('flash');
let flashT = 0;
function flash(text: string, color: string) {
  flashEl.textContent = text;
  flashEl.style.color = color;
  flashEl.style.opacity = '1';
  flashT = 0.8;
}

// ── 開槍與命中 ───────────────────────────────────────────

let lastFireT = -Infinity;
/** 這一槍倒下的狗的位置，用來通知目擊的同伴。 */
const falls: { x: number; z: number; by: number }[] = [];

function fire() {
  if (phase !== 'play' || portrait) return;
  const now = performance.now() / 1000;
  // 喊聲、備用按鈕、空白鍵共用冷卻。冷卻中的輸入不算開槍，也不算空喊。
  if (now - lastFireT < params.shout_cooldown_s) return;
  lastFireT = now;
  shouts++;
  camera.updateMatrixWorld();

  let hits = 0;
  const ndc = new THREE.Vector3();
  for (const d of dogs) {
    if (d.state === 'ko') continue;
    // 狗的身體中心必須在畫面內、水平距離內，而且中間沒有高於 1.2 m 的牆或家具
    const c = d.pos.clone().setY(0.45);
    if (Math.hypot(c.x - player.x, c.z - player.z) > params.hit_distance_m) continue;
    ndc.copy(c).project(camera);
    if (ndc.z > 1 || ndc.z < -1 || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) continue;
    if (world.blocked(player.x, player.z, c.x, c.z, 1.2)) continue;
    const r = d.hit();
    if (r !== 'none') {
      hits++;
      falls.push({ x: d.pos.x, z: d.pos.z, by: d.id });
    }
    if (r === 'ko') playAt(d, 'dog_ko', 1);
    if (r === 'fake') playAt(d, 'dog_fake_hit', 1);
  }
  notifyWitnesses();

  if (hits === 0) {
    // 一隻都沒打中才是空喊
    misses++;
    flash('ㄅㄧㄤˋ… 沒打中', '#ff8a80');
    sfx.play('biang_miss', 0.8);
  } else {
    flash(`ㄅㄧㄤˋㄅㄧㄤˋ！ ${hits} 隻`, '#ffe066');
    sfx.biang();
  }
  updateScore();
  if (koCount() === dogs.length) endRound(true);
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

$('fire').addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  e.preventDefault();
  fire();
  detector.noteExternalFire();
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && phase === 'play') {
    fire();
    detector.noteExternalFire();
  }
});

function endRound(allDown: boolean) {
  phase = 'done';
  flashEl.style.opacity = '0';
  flashT = 0;
  updateScore();
  let bonus = 0;
  if (allDown) {
    // 全部真昏迷提早結束：剩下的整秒數每秒加分
    bonus = Math.floor(timeLeft) * params.score_time_bonus_per_s;
    score += bonus;
  }
  $('resultTitle').textContent = allDown ? '全部昏迷！' : '時間到！';
  $('finalScore').textContent = `${score} 分`;
  $('resultDetail').textContent =
    `真昏迷 ${koCount()}/${dogs.length} 隻・喊了 ${shouts} 次・空喊 ${misses} 次・用時 ${Math.round(elapsed)} 秒` +
    (bonus ? `・時間加分 +${bonus}` : '');
  $('result').style.display = 'flex';
  sfx.play('round_end', 0.9);
  stopAllLoops();
  $('fire').style.display = 'none';
}

// ── 開始畫面與校正 ───────────────────────────────────────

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
  }
});

// ── 除錯介面 ─────────────────────────────────────────────

(window as unknown as { __game: unknown }).__game = {
  fire: () => {
    fire();
  },
  get phase() {
    return phase;
  },
  get dogs() {
    return dogs.map((d) => ({ id: d.id, state: d.state, faker: d.faker, activity: d.activity, x: d.pos.x, z: d.pos.z }));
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
  get player() {
    return { x: player.x, z: player.z, yaw, pitch };
  },
  shoot: fire,
  startRound,
  setView(x: number, z: number, newYaw: number, newPitch?: number) {
    player.set(x, 0, z);
    yaw = newYaw;
    if (typeof newPitch === 'number') pitch = newPitch;
  },
};

// ── 主迴圈 ───────────────────────────────────────────────

let lastT = performance.now();

function frame(t: number) {
  requestAnimationFrame(frame);
  // 直向時 dt 為 0，等於暫停
  const dt = portrait ? 0 : Math.min(0.05, (t - lastT) / 1000);
  lastT = t;

  $('hud').style.visibility = phase === 'play' ? 'visible' : 'hidden';

  if (phase === 'play') {
    elapsed += dt;
    timeLeft -= dt;
    if (timeLeft <= 0) {
      timeLeft = 0;
      endRound(false);
    }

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
      const step = params.player_speed_mps * k * dt;
      player.x += (fx * -ny + rx * nx) * step;
      player.z += (fz * -ny + rz * nx) * step;
      world.resolve(player, PLAYER_RADIUS);
    }

    for (const d of dogs) d.update(dt, player, yaw, params);
    updateArt(dt);
    updateDogSounds();

    flashT -= dt;
    if (flashT <= 0) flashEl.style.opacity = '0';

    const m = Math.floor(timeLeft / 60);
    const s = Math.ceil(timeLeft % 60);
    $('time').textContent = s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
    $('ko').textContent = `昏迷 ${koCount()}/${dogs.length}`;
    $('score').textContent = `${score} 分`;
  } else {
    for (const d of dogs) d.update(0, player, yaw, params);
  }

  camera.position.set(player.x, EYE_HEIGHT, player.z);
  camera.rotation.set(0, 0, 0);
  camera.rotateY(yaw);
  camera.rotateX(pitch);
  renderer.render(world.scene, camera);
}

void loadParams().then((p) => {
  params = p;
  detector = new ShoutDetector({
    params: p,
    onFire: () => {
      if (phase === 'play') fire();
    },
    onLevel: (db) => {
      if (phase === 'calib') $('meterBar').style.width = Math.max(0, Math.min(100, (db + 70) * 1.4)) + '%';
    },
    onCalibration: (e) => {
      $('calibText').textContent = e.message || '';
      if (e.phase === 'done') setTimeout(finishCalibration, 700);
    },
  });
  // 先在選單後面跑一次開局，順便預載美術
  startRound();
  phase = 'menu';
  $('fire').style.display = 'none';
  requestAnimationFrame(frame);
});
