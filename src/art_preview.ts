import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Params } from './config';
import type { Dog, DogState } from './dog';
import {
  activityClips,
  buildClips,
  buildFidgetClips,
  COMMON_CLIPS,
  FALL_STYLES,
  FIDGET_KINDS,
  GETUP_LEN,
  LOOK_LEN,
  type FallStyle,
  type FidgetKind,
} from './dog_clips';
import { buildCurtain, buildDog, lookFor, PROP_CLIPS, RIG, setDownFace, type DogRig, type PropName } from './dog_model';
import { lowSurfaces, type Collider, type Surface, type World } from './world';

const artParam = new URLSearchParams(location.search).get('art');
/** 預設就是美術版。?art=0 退回舊的方塊場景和方塊狗。 */
export const ART_ENABLED = artParam !== '0';
/** ?art=1：強制這一局出現曬太陽、聽音樂、躲貓貓，方便檢查。 */
export const ART_SHOWCASE = artParam === '1';

// ── 載入 ────────────────────────────────────────────────

/** 要下載的只有場景。狗的模型和動作都是程式產生的（dog_model.ts、dog_clips.ts）。 */
const SCENE_FILE = 'house_scene';
const ALL_FILES = [SCENE_FILE];

/** 載入進度，給開始畫面顯示。 */
export const artStatus = {
  loaded: 0,
  total: ART_ENABLED ? ALL_FILES.length : 0,
  /** 載入結束（不管成功或失敗）。 */
  ready: !ART_ENABLED,
  sceneOk: false,
  dogsOk: false,
};

const loader = new GLTFLoader();
const gltfCache = new Map<string, Promise<GLTF>>();

function loadGltf(name: string) {
  let p = gltfCache.get(name);
  if (!p) {
    p = loader.loadAsync('./models/' + name + '.glb').then((g) => {
      artStatus.loaded++;
      return g;
    });
    gltfCache.set(name, p);
  }
  return p;
}

// ── 場景與碰撞 ───────────────────────────────────────────

/** 只有名稱符合這個規則的網格才變成實心碰撞。 */
const SOLID_RE =
  /^(N|W|S\d*|E\d*|D\d*|H\d*|BedDiv|LivDiv|Counter[AB]|Fridge|Tub|ToiletBase|ToiletTank|SinkCab|DoubleBed|Headboard|Wardrobe|SingleBed|Bookshelf\w*|Desk|Sofa|SofaArm[LR]|SofaBack|TVStand|Suitcase|DogHouse|Trunk|LoungeSeat|LoungeBack|ChairSeat|ChairBack|LampPole|Pole[AB]|MailPost|Nightstand|GuestNight|GuestHead|Coffee|YardTable)$/;
const FENCE_RE = /^(Pk|Py|Rail)/;
/** 狗踩得上去的家具頂面（比碰撞盒本身高一點的軟墊）。 */
const SURFACE_RE = /^(Mattress|GuestMattress|GuestBlanket|SofaSeatCush\d|LoungeCushion|ToiletLid)$/;
/** 不參與合併、要單獨控制的網格。 */
const KEEP_RE = /^TVScreen$/;

/** 依翻轉後的美術場景重建碰撞盒。 */
function buildColliders(root: THREE.Object3D): Collider[] {
  root.updateMatrixWorld(true);
  const out: Collider[] = [];
  const fence = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 };
  let fenceParts = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const box = new THREE.Box3().setFromObject(mesh);
    const minZ = box.min.z;
    const maxZ = box.max.z;
    if (FENCE_RE.test(mesh.name)) {
      fence.minX = Math.min(fence.minX, box.min.x);
      fence.maxX = Math.max(fence.maxX, box.max.x);
      fence.minZ = Math.min(fence.minZ, minZ);
      fence.maxZ = Math.max(fence.maxZ, maxZ);
      fenceParts++;
      return;
    }
    // 高度低於 0.25 m 的網格不當碰撞
    if (!SOLID_RE.test(mesh.name) || box.max.y < 0.25) return;
    let maxX = box.max.x;
    // 舊保護：書櫃外側如果伸進東側門口（z -1 到 2），把碰撞補到牆外側，
    // 免得玩家停在牆的厚度裡。v4 的書櫃不到門口，這段不會生效。
    if (/^Bookshelf/.test(mesh.name) && maxX > 5.4 && maxX < 6.14 && maxZ > -1 && minZ < 2) maxX = 6.14;
    out.push({ minX: box.min.x, maxX, minZ, maxZ, h: box.max.y });
  });
  if (fenceParts) {
    // 圍籬合成四條邊，厚 0.12 m、高 1.15 m
    const t = 0.12;
    const h = 1.15;
    out.push({ minX: fence.minX, maxX: fence.maxX, minZ: fence.minZ, maxZ: fence.minZ + t, h });
    out.push({ minX: fence.minX, maxX: fence.maxX, minZ: fence.maxZ - t, maxZ: fence.maxZ, h });
    out.push({ minX: fence.minX, maxX: fence.minX + t, minZ: fence.minZ, maxZ: fence.maxZ, h });
    out.push({ minX: fence.maxX - t, maxX: fence.maxX, minZ: fence.minZ, maxZ: fence.maxZ, h });
  }
  return out;
}

/** 狗踩得上去的平面：矮的碰撞盒，加上床墊、坐墊這些比較高的軟墊。 */
function buildSurfaces(root: THREE.Object3D, colliders: Collider[]): Surface[] {
  const out = lowSurfaces(colliders);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !SURFACE_RE.test(mesh.name)) return;
    const box = new THREE.Box3().setFromObject(mesh);
    out.push({ minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, y: box.max.y });
  });
  return out;
}

/**
 * 場景有一千三百多個獨立網格（每片磁磚、每根圍籬都是一個），手機上 draw call 太多。
 * 碰撞建完之後，把同材質的靜態網格合併成一個，畫面不變。
 */
function mergeStatic(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const merged: THREE.Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || KEEP_RE.test(mesh.name) || Array.isArray(mesh.material)) return;
    const rel = new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld);
    const geo = mesh.geometry.clone();
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
    }
    if (!geo.attributes.normal) geo.computeVertexNormals();
    geo.applyMatrix4(rel);
    if (rel.determinant() < 0 && geo.index) {
      // 鏡射過的物件：把三角形的繞向翻回來
      const idx = geo.index.array;
      for (let i = 0; i < idx.length; i += 3) {
        const t = idx[i];
        idx[i] = idx[i + 2];
        idx[i + 2] = t;
      }
    }
    let list = groups.get(mesh.material);
    if (!list) groups.set(mesh.material, (list = []));
    list.push(geo);
    merged.push(mesh);
  });
  for (const [material, geos] of groups) {
    const allIndexed = geos.every((g) => g.index);
    const input = allIndexed ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g));
    const geo = mergeGeometries(input, false);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'merged_' + material.name;
    root.add(mesh);
    for (const g of geos) g.dispose();
  }
  for (const mesh of merged) mesh.removeFromParent();
}

let tvScreen: THREE.Mesh | null = null;
let tvMaterial: THREE.MeshStandardMaterial | null = null;

async function setupScene(world: World, params: Params) {
  const scene = (await loadGltf(SCENE_FILE)).scene;
  scene.name = 'artScene';
  // 場景 glb 的 z 軸和遊戲相反
  scene.scale.z = -1;
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) m.side = THREE.DoubleSide;
    }
  });
  world.group.visible = false;
  world.scene.add(scene);

  const colliders = buildColliders(scene);
  if (colliders.length) {
    world.colliders.splice(0, world.colliders.length, ...colliders);
    world.surfaces = buildSurfaces(scene, colliders);
  }
  (window as unknown as { __artColliders: Collider[] }).__artColliders = world.colliders;

  const screen = scene.getObjectByName('TVScreen') as THREE.Mesh | undefined;
  if (screen?.isMesh) {
    tvScreen = screen;
    tvMaterial = (screen.material as THREE.MeshStandardMaterial).clone();
    screen.material = tvMaterial;
  }

  if (params.merge_scene_meshes) mergeStatic(scene);

  // glb 的顏色是粉彩色，用原本的燈光強度會偏灰；整體調亮一點
  if (params.art_light_scale !== 1) {
    for (const o of world.scene.children) {
      const light = o as THREE.Light;
      if (light.isLight) light.intensity *= params.art_light_scale;
    }
  }
}

// ── 狗的模型與動畫 ───────────────────────────────────────

let clipLibrary: Map<string, THREE.AnimationClip> | null = null;
let fidgetLibrary: Map<FidgetKind, THREE.AnimationClip> | null = null;

let preload: Promise<void> | null = null;

/** 載入美術場景、準備狗的動作。只會真的跑一次。 */
export function preloadArt(world: World, params: Params) {
  if (!ART_ENABLED) return Promise.resolve();
  preload ??= (async () => {
    // 場景和狗各自失敗不互相影響
    try {
      clipLibrary = buildClips();
      fidgetLibrary = buildFidgetClips();
      artStatus.dogsOk = true;
    } catch (err) {
      console.warn('art dogs failed', err);
    }
    try {
      await setupScene(world, params);
      artStatus.sceneOk = true;
    } catch (err) {
      console.warn('art scene failed', err);
    }
    artStatus.ready = true;
  })();
  return preload;
}

type Phase = '' | 'enter' | 'loop' | 'exit';

interface ArtDog {
  dog: Dog;
  rig: DogRig;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  fidgets: Map<FidgetKind, THREE.AnimationAction>;
  shadow: THREE.Mesh;
  /** 這隻狗倒下的樣子。真昏迷、裝昏迷都用同一種。 */
  fall: FallStyle;
  current: string;
  prev: THREE.Vector3;
  prevState: DogState;
  phase: Phase;
  /** 正在播活動的結束動作（被嚇到跳起來）。 */
  exiting: boolean;
  /** 裝昏迷的狗正在偷溜。 */
  creeping: boolean;
  /** 裝昏迷的狗正在睜眼偷看。 */
  looking: boolean;
  wasPeeking: boolean;
  /** 被喊中後彈起來的動畫時間；小於 0 表示沒有。 */
  popT: number;
  popAmp: number;
  fidgetT: number;
  /** 距離下一次眨眼還有多久；小於 0 表示正在眨。 */
  blinkT: number;
  /** 這個狀態已經持續多久。 */
  phaseT: number;
  index: number;
}

const entries: ArtDog[] = [];
const byDog = new WeakMap<Dog, ArtDog>();
let generation = 0;
let fidgetInterval: [number, number] = [8, 15];

/** 給其他模組掛的事件。 */
export const artEvents = {
  /** 狗做了一個日常小動作。 */
  onFidget: (_dog: Dog, _kind: FidgetKind) => {},
};

/** 每一局開始時呼叫：幫這一局的狗換上美術模型。 */
export async function attachDogs(world: World, dogs: Dog[], params: Params) {
  if (!ART_ENABLED) return;
  const gen = ++generation;
  entries.length = 0;
  for (const p of roundProps) p.removeFromParent();
  roundProps.length = 0;
  fidgetInterval = params.idle_action_interval_s;
  await preloadArt(world, params);
  // 等載入的時候又開了新的一局：這一批狗已經不在場上了
  if (gen !== generation || !artStatus.dogsOk) return;
  dogs.forEach((dog, index) => {
    try {
      attachDog(dog, index);
    } catch (err) {
      console.warn('art dog failed', err);
    }
  });
}

let shadowGeo: THREE.BufferGeometry | null = null;
let shadowMat: THREE.Material | null = null;

/** 腳下一塊淡淡的影子，讓狗看起來是踩在地上的。 */
function makeShadow() {
  shadowGeo ??= new THREE.CircleGeometry(0.36, 14).rotateX(-Math.PI / 2);
  shadowMat ??= new THREE.MeshBasicMaterial({ color: '#3a2a1a', transparent: true, opacity: 0.2, depthWrite: false });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.name = 'DogShadow';
  shadow.renderOrder = 1;
  return shadow;
}

function attachDog(dog: Dog, index: number) {
  const rig = buildDog(lookFor(dog.activity, index), dog.activity);
  dog.body.visible = false;
  dog.hasArt = true;
  dog.root.add(rig.root);
  keepOrHideBlockProp(dog);
  const shadow = makeShadow();
  dog.root.add(shadow);

  // 躲貓貓的窗簾留在活動點，不跟著狗跑
  const scene = dog.root.parent;
  if (dog.activity === 'peek' && scene) {
    const curtain = buildCurtain();
    curtain.position.copy(dog.home);
    curtain.rotation.y = dog.facing;
    scene.add(curtain);
    roundProps.push(curtain);
  }

  // 只綁這隻狗用得到的動作（別的活動的道具牠身上沒有）
  const mixer = new THREE.AnimationMixer(rig.root);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const name of [...COMMON_CLIPS, ...activityClips(dog.activity)]) {
    const clip = clipLibrary!.get(name);
    if (clip) actions.set(name, mixer.clipAction(clip));
  }
  const fidgets = new Map<FidgetKind, THREE.AnimationAction>();
  for (const [kind, clip] of fidgetLibrary!) {
    const a = mixer.clipAction(clip);
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = false;
    fidgets.set(kind, a);
  }

  // 告訴狗的邏輯：這些動作要花多久
  dog.peekLen = LOOK_LEN;
  dog.getUpHold = GETUP_LEN;

  const [lo, hi] = fidgetInterval;
  const e: ArtDog = {
    dog,
    rig,
    mixer,
    actions,
    fidgets,
    shadow,
    fall: FALL_STYLES[Math.floor(Math.random() * FALL_STYLES.length)],
    current: '',
    prev: dog.pos.clone(),
    prevState: dog.state,
    phase: '',
    exiting: false,
    creeping: false,
    looking: false,
    wasPeeking: false,
    popT: -1,
    popAmp: 0,
    // 開局時大家錯開，不要同時做小動作
    fidgetT: Math.min(lo, 3) + Math.random() * hi,
    blinkT: 1 + Math.random() * 3,
    phaseT: 0,
    index,
  };
  entries.push(e);
  byDog.set(dog, e);
}

/** 這一局留在場上、不跟著狗移動的東西（玩具球、院子裡的狗窩墊、躲貓貓的窗簾）。 */
const roundProps: THREE.Object3D[] = [];

/**
 * 方塊狗的活動道具。美術狗自己有書、鍋鏟這些，所以大多藏起來；
 * 玩具球和院子裡睡覺用的墊子留在原地當擺設（不跟著狗跑）。
 */
function keepOrHideBlockProp(dog: Dog) {
  const prop = dog.prop;
  if (!prop) return;
  dog.prop = null;
  const onGround = dog.world.surfaceY(dog.pos.x, dog.pos.z) === 0;
  if (dog.activity === 'toy' || (dog.activity === 'sleep' && onGround)) {
    dog.root.updateMatrixWorld(true);
    const scene = dog.root.parent;
    if (scene) {
      scene.attach(prop);
      prop.visible = true;
      roundProps.push(prop);
      return;
    }
  }
  prop.visible = false;
}

interface ActivityClips {
  enter?: string;
  loop: string;
  exit?: string;
}

/** 被嚇跑過的狗安定下來後不再做原本的活動，只會緊張地張望。 */
const NERVOUS: ActivityClips = { loop: 'nervous' };

function clipsFor(e: ArtDog): ActivityClips | null {
  const dog = e.dog;
  if (dog.displaced) return NERVOUS;
  // 循環動作的名稱就是活動名稱；music 就是 music，不和看書共用
  if (!e.actions.has(dog.activity)) return null;
  return { enter: dog.activity + '_enter', loop: dog.activity, exit: dog.activity + '_exit' };
}

const FADE = 0.16;

function clipLength(e: ArtDog, name: string) {
  return e.actions.get(name)?.getClip().duration ?? 0;
}

function clipDone(e: ArtDog, name: string) {
  const a = e.actions.get(name);
  if (!a) return true;
  return a.time >= a.getClip().duration - 0.03 || !a.isRunning();
}

/** 換動作。fade 秒內從上一個動作過渡過來。 */
function play(e: ArtDog, name: string, loop: boolean, fade = FADE, speed = 1) {
  if (e.current === name) return;
  for (const [key, a] of e.actions) {
    if (key === name || key.startsWith('look_')) continue;
    if (!a.enabled || (!a.isRunning() && !a.paused)) continue;
    if (fade > 0) a.fadeOut(fade);
    else a.stop();
  }
  const a = e.actions.get(name);
  if (a) {
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    a.clampWhenFinished = !loop;
    a.timeScale = speed;
    if (fade > 0) a.fadeIn(fade);
    a.play();
  }
  e.current = name;
  e.phaseT = 0;
}

function setPhase(e: ArtDog, phase: Phase) {
  if (e.phase !== phase) {
    e.phase = phase;
    e.phaseT = 0;
  }
}

function startPop(e: ArtDog, amp: number) {
  e.popT = 0;
  e.popAmp = amp;
}

function playFidget(e: ArtDog) {
  const kinds = e.current === 'sleep' ? (['wag'] as FidgetKind[]) : FIDGET_KINDS;
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  const a = e.fidgets.get(kind);
  if (!a) return;
  a.reset();
  a.play();
  artEvents.onFidget(e.dog, kind);
}

/** 依狗的狀態切換動畫。每一幀呼叫。 */
export function updateArt(dt: number) {
  if (!ART_ENABLED) return;
  let tvWatched = false;
  for (const e of entries) {
    updateDog(e, dt);
    if (e.current === 'tv' || e.current === 'tv_enter') tvWatched = true;
  }
  updateTv(dt, tvWatched);
}

function updateDog(e: ArtDog, dt: number) {
  const dog = e.dog;
  const moved = dog.pos.distanceTo(e.prev) > 0.01;
  e.prev.copy(dog.pos);
  e.phaseT += dt;

  const wasDown = e.prevState === 'ko' || e.prevState === 'fake';
  if (dog.isDown && !wasDown) startPop(e, 0.34);
  else if (dog.state === 'ko' && e.prevState === 'fake') startPop(e, 0.16);

  const look = e.actions.get('look_' + e.fall);
  if (dog.isDown) {
    // 真昏迷和裝昏迷倒下的動作完全一樣：播一次，停在最後的姿勢
    if (!wasDown) {
      play(e, 'ko_' + e.fall, false, 0.08);
      setPhase(e, '');
      e.looking = false;
      e.wasPeeking = false;
    }
    // 裝昏迷的狗偷看：抬頭、睜開一隻眼睛
    const peeking = dog.state === 'fake' && dog.peeking > 0;
    if (peeking && !e.wasPeeking) {
      e.looking = true;
      look?.reset().setLoop(THREE.LoopOnce, 1).play();
    } else if (!peeking && e.looking) {
      e.looking = false;
      look?.fadeOut(0.15);
    }
    e.wasPeeking = peeking;
  } else {
    if (wasDown) {
      e.looking = false;
      e.wasPeeking = false;
      look?.stop();
    }
    updateActive(e, dog, dt, moved);
  }

  e.prevState = dog.state;
  // 下一次被嚇到時，結束動作要播多久
  const clips = clipsFor(e);
  dog.exitHold = dog.state === 'idle' && clips?.exit && (e.phase === 'enter' || e.phase === 'loop') ? clipLength(e, clips.exit) : 0;

  e.mixer.update(dt);
  applyTransform(e, dt);
  updateFace(e, dt);
  updateProps(e);
}

/** 活著的狗：走過去 → 開始 → 循環 → 被嚇到跳起來 → 逃跑。 */
function updateActive(e: ArtDog, dog: Dog, dt: number, moved: boolean) {
  const clips = clipsFor(e);
  const atHome = dog.home.distanceTo(dog.pos) <= 0.45;

  if (dog.state === 'flee' && e.prevState === 'idle') {
    // 正在做活動時被嚇到：先播該活動的結束動作，再逃跑
    e.creeping = false;
    e.exiting = !!clips?.exit && (e.phase === 'enter' || e.phase === 'loop');
    setPhase(e, e.exiting ? 'exit' : '');
  } else if (dog.state === 'flee' && e.prevState === 'fake') {
    // 裝昏迷的狗爬起來溜走
    e.creeping = true;
    e.exiting = false;
    setPhase(e, '');
  }
  if (dog.state !== 'flee') {
    e.exiting = false;
    e.creeping = false;
  }

  if (dog.state === 'flee' && e.exiting && clips?.exit) {
    play(e, clips.exit, false);
    if (dog.holdT <= 0 || clipDone(e, clips.exit)) {
      dog.holdT = 0;
      e.exiting = false;
      setPhase(e, '');
      play(e, 'run', true, 0.1);
    }
    return;
  }

  if (dog.state === 'flee') {
    // 偷溜的狗踮著腳尖走；holdT 還沒歸零時是在原地爬起來
    if (e.creeping) play(e, 'creep', true, dog.holdT > 0 ? GETUP_LEN * 0.8 : FADE);
    else play(e, 'run', true);
    setPhase(e, '');
    return;
  }

  if (dog.state === 'pant') {
    play(e, 'pant', true, 0.2);
    setPhase(e, '');
    return;
  }

  // idle
  if (moved || !atHome) {
    play(e, 'walk', true);
    setPhase(e, '');
    return;
  }
  if (!clips) {
    play(e, '', false);
    setPhase(e, '');
    return;
  }
  if (e.phase !== 'enter' && e.phase !== 'loop') {
    if (clips.enter) {
      setPhase(e, 'enter');
      e.current = '';
      play(e, clips.enter, false);
    } else {
      setPhase(e, 'loop');
      play(e, clips.loop, true, 0.3);
    }
  }
  if (e.phase === 'enter' && clips.enter && clipDone(e, clips.enter)) {
    setPhase(e, 'loop');
    play(e, clips.loop, true, 0.12);
  }
  if (e.phase === 'loop') {
    // 每隔 idle_action_interval_s 做一個日常小動作
    e.fidgetT -= dt;
    if (e.fidgetT <= 0) {
      const [lo, hi] = fidgetInterval;
      e.fidgetT = lo + Math.random() * (hi - lo);
      playFidget(e);
    }
  }
}

/** 模型相對狗的位置：站在家具上要墊高，被喊中時彈一下。 */
function applyTransform(e: ArtDog, dt: number) {
  const dog = e.dog;
  let y = dog.lift;
  let squash = 0;
  if (e.popT >= 0) {
    e.popT += dt;
    const up = 0.32;
    const settle = 0.22;
    if (e.popT < up) {
      const u = e.popT / up;
      y += e.popAmp * Math.sin(Math.PI * u);
      squash = -0.12 * Math.sin(Math.PI * u);
    } else if (e.popT < up + settle) {
      const u = (e.popT - up) / settle;
      squash = 0.2 * Math.sin(Math.PI * u) * (1 - u);
    } else {
      e.popT = -1;
    }
  }
  const root = e.rig.root;
  root.position.set(0, y, 0);
  root.rotation.set(0, 0, 0);
  root.scale.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6);

  // 影子留在腳下的平面上，跟著身體走（躲貓貓、躺椅上身體不在正中間）；倒下時攤大一點
  e.rig.belly.getWorldPosition(shadowAt);
  dog.root.worldToLocal(shadowAt);
  const wide = dog.isDown ? 1.35 : 1;
  e.shadow.position.set(shadowAt.x, dog.lift + 0.015, shadowAt.z);
  e.shadow.scale.set(wide, 1, wide * 1.15);
}

const shadowAt = new THREE.Vector3();

/** 表情：昏迷時是 ✕ 眼，裝昏迷偷看時睜開一隻；平常偶爾眨眼。動畫更新之後才蓋上去。 */
function updateFace(e: ArtDog, dt: number) {
  const dog = e.dog;
  const rig = e.rig;
  const down = dog.isDown;
  // 側躺時朝上的是 -x 那一隻眼睛
  const peekEye = down && e.looking;
  setDownFace(rig, down, peekEye);
  rig.tongue.visible = rig.tongue.scale.x > 0.3;

  if (down) return;
  e.blinkT -= dt;
  if (e.blinkT < -0.11) e.blinkT = 1.8 + Math.random() * 3.5;
  if (e.blinkT < 0) {
    // 眼睛本來就瞇著或瞪大時不眨
    for (const eye of rig.eyes) {
      const k = eye.scale.y / RIG.eyeScale.y;
      if (k > 0.85 && k < 1.1) eye.scale.y *= 0.12;
    }
  }
}

function updateProps(e: ArtDog) {
  const c = e.current;
  for (const [name, prop] of Object.entries(e.rig.props)) {
    prop.visible = PROP_CLIPS[name as PropName].includes(c);
  }
  const bubble = e.rig.props.SnoreBubble;
  if (bubble?.visible) {
    // 鼻涕泡泡：跟著呼吸慢慢吹大，破掉再重來
    const u = (e.phaseT % 3) / 3;
    bubble.scale.setScalar(u < 0.9 ? 0.25 + 1.1 * u : 0.01);
  }
}

// ── 電視 ────────────────────────────────────────────────

let tvT = 0;
let tvHue = 0.55;
const tvBase = new THREE.Color();
let tvBaseSaved = false;

/** 有狗在看電視時，螢幕會閃。 */
function updateTv(dt: number, watched: boolean) {
  if (!tvMaterial || !tvScreen) return;
  if (!tvBaseSaved) {
    tvBase.copy(tvMaterial.color);
    tvBaseSaved = true;
  }
  if (!watched) {
    tvMaterial.emissive.setRGB(0, 0, 0);
    tvMaterial.color.copy(tvBase);
    return;
  }
  tvT -= dt;
  if (tvT <= 0) {
    tvT = 0.18 + Math.random() * 0.5;
    tvHue = (tvHue + 0.13 + Math.random() * 0.4) % 1;
    tvMaterial.color.setHSL(tvHue, 0.55, 0.55);
    tvMaterial.emissive.setHSL(tvHue, 0.7, 0.32);
  }
}

// ── 給其他模組查詢 ───────────────────────────────────────

/** 這隻狗現在在播哪個動作。沒有美術模型時回傳 null。 */
export function artClipOf(dog: Dog): { clip: string; phase: Phase; time: number } | null {
  const e = byDog.get(dog);
  if (!e) return null;
  const action = e.actions.get(e.current);
  return { clip: e.current, phase: e.phase, time: action ? action.time : 0 };
}

/** 除錯：回報每隻狗的活動和目前動畫。 */
(window as unknown as { __artClips: () => unknown }).__artClips = () =>
  entries.map((e) => ({
    id: e.dog.id,
    state: e.dog.state,
    activity: e.dog.activity,
    clip: e.current,
    phase: e.phase,
    coat: e.rig.look.coat,
    outfit: e.rig.look.outfit,
    fall: e.fall,
    looking: e.looking,
  }));
