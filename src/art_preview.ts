import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneModel } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Params } from './config';
import type { Dog, DogState } from './dog';
import {
  addProps,
  buildExtraClips,
  buildFidgetClips,
  FIDGET_KINDS,
  GETUP_LEN,
  readRest,
  type DogProps,
  type FidgetKind,
} from './dog_clips';
import { lowSurfaces, type Collider, type Surface, type World } from './world';

const artParam = new URLSearchParams(location.search).get('art');
/** 預設就是美術版。?art=0 退回舊的方塊場景和方塊狗。 */
export const ART_ENABLED = artParam !== '0';
/** ?art=1：強制這一局出現曬太陽、聽音樂、躲貓貓，方便檢查。 */
export const ART_SHOWCASE = artParam === '1';

// ── 載入 ────────────────────────────────────────────────

/** 沒有指定模型的活動，依出場順序輪流用這幾隻。 */
const DOG_MODELS = ['dog_base', 'dog_cook', 'dog_read', 'dog_rich', 'dog_peek', 'dog_zoom'];

/** 每個 glb 裡是一組逐節點的 clip，要一起播。 */
const CLIP_FILES = [
  'walk',
  'walk_to_act',
  'leave',
  'cook',
  'peek',
  'read_music',
  'dance',
  'sunbathe',
  'ko',
  'fake',
  'cook_enter',
  'cook_exit',
  'peek_enter',
  'peek_exit',
  'read_enter',
  'read_exit',
  'music',
  'music_enter',
  'music_exit',
  'dance_enter',
  'dance_exit',
  'sun_enter',
  'sun_exit',
];

const SCENE_FILE = 'house_scene';
const ALL_FILES = [SCENE_FILE, ...DOG_MODELS, ...CLIP_FILES];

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

/** 這幾種活動有專屬的狗。 */
function fixedModel(dog: Dog) {
  if (dog.activity === 'sun') return 'dog_rich';
  if (dog.activity === 'peek') return 'dog_peek';
  if (dog.activity === 'music' || dog.activity === 'read') return 'dog_read';
  if (dog.activity === 'cook') return 'dog_cook';
  if (dog.activity === 'toy') return 'dog_zoom';
  return null;
}

/**
 * 決定每隻狗用哪個模型。有專屬模型的活動先拿走自己的；
 * 其他的狗輪流挑目前場上最少的那一種，同一種模型才不會擠在一起。
 */
function assignModels(dogs: Dog[]) {
  const used = new Map<string, number>(DOG_MODELS.map((m) => [m, 0]));
  const models: (string | null)[] = dogs.map(fixedModel);
  for (const m of models) if (m) used.set(m, used.get(m)! + 1);
  return models.map((m, i) => {
    if (m) return m;
    let best = DOG_MODELS[i % DOG_MODELS.length];
    for (let k = 0; k < DOG_MODELS.length; k++) {
      const cand = DOG_MODELS[(i + k) % DOG_MODELS.length];
      if (used.get(cand)! < used.get(best)!) best = cand;
    }
    used.set(best, used.get(best)! + 1);
    return best;
  });
}

/** 曬太陽需要的擬人四肢，一般狗模型裡沒有。 */
const SUN_LIMBS = ['FA0', 'FA1', 'FT2', 'FT3', 'HP0', 'HP1', 'SH2', 'SH3', 'TH2', 'TH3', 'UA0', 'UA1'];
/** 聽音樂的狗要藏起來的書和眼鏡。 */
const BOOK_GLASSES_RE = /^(Cover|Page|Glasses|Bridge|Temple)/;
/** 窗簾零件做在躲貓貓的模型裡，只有躲貓貓才顯示。 */
const CURTAIN_RE = /^(CurtainPleat|Rod)/;

let clipLibrary: Map<string, THREE.AnimationClip[]> | null = null;
let fidgetLibrary: Map<FidgetKind, THREE.AnimationClip> | null = null;
let loadedModels: Map<string, GLTF> | null = null;

async function loadDogAssets() {
  const names = [...new Set([...DOG_MODELS, ...CLIP_FILES])];
  const gltfs = await Promise.all(names.map(loadGltf));
  loadedModels = new Map(names.map((n, i) => [n, gltfs[i]]));

  const library = new Map<string, THREE.AnimationClip[]>();
  for (const name of CLIP_FILES) {
    const clips = loadedModels.get(name)!.animations.map((src) => {
      const clip = src.clone();
      // leave 會把狗原地轉 180° 再往前推約 1.2 m。位置和朝向都由遊戲的移動負責
      // （逃跑方向是隨機的，不一定是背後），所以兩條都拿掉，不然狗會倒退著跑。
      // 躲貓貓的開始和結束會把狗移進窗簾，那段 Dog.position 要保留。
      if (name === 'leave') clip.tracks = clip.tracks.filter((t) => !t.name.startsWith('Dog.'));
      return clip;
    });
    library.set(name, clips);
  }
  // 美術還沒做的動作用程式補上
  const rest = readRest(loadedModels.get('dog_base')!.scene);
  for (const [name, clips] of buildExtraClips(rest)) library.set(name, clips);
  clipLibrary = library;
  fidgetLibrary = buildFidgetClips(rest);
}

let preload: Promise<void> | null = null;

/** 載入美術場景、狗和動畫。只會真的跑一次。 */
export function preloadArt(world: World, params: Params) {
  if (!ART_ENABLED) return Promise.resolve();
  preload ??= (async () => {
    // 先全部開始下載，場景和狗各自失敗不互相影響
    const dogs = loadDogAssets().then(
      () => (artStatus.dogsOk = true),
      (err) => console.warn('art dogs failed', err),
    );
    try {
      await setupScene(world, params);
      artStatus.sceneOk = true;
    } catch (err) {
      console.warn('art scene failed', err);
    }
    await dogs;
    artStatus.ready = true;
  })();
  return preload;
}

type Phase = '' | 'enter' | 'loop' | 'exit';

interface ArtDog {
  dog: Dog;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction[]>;
  fidgets: Map<FidgetKind, THREE.AnimationAction>;
  props: DogProps | null;
  current: string;
  prev: THREE.Vector3;
  prevState: DogState;
  phase: Phase;
  /** leave 動作還要播多久。 */
  leaving: number;
  exiting: boolean;
  /** 裝昏迷的狗正在睜眼轉頭。 */
  looking: boolean;
  wasPeeking: boolean;
  /** 被喊中後彈起來的動畫時間；小於 0 表示沒有。 */
  popT: number;
  popAmp: number;
  fidgetT: number;
  /** 這個狀態已經持續多久。 */
  phaseT: number;
  index: number;
  modelKey: string;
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
  const models = assignModels(dogs);
  dogs.forEach((dog, index) => {
    try {
      attachDog(dog, index, models[index]);
    } catch (err) {
      console.warn('art dog failed', err);
    }
  });
}

function attachDog(dog: Dog, index: number, key: string) {
  const model = cloneModel(loadedModels!.get(key)!.scene);
  model.name = 'artDog';
  dog.body.visible = false;
  dog.hasArt = true;
  dog.root.add(model);
  keepOrHideBlockProp(dog);

  // 窗簾做在躲貓貓的模型裡。別的活動用不到；躲貓貓的要留在窗邊，不能跟著狗跑
  const curtain: THREE.Object3D[] = [];
  model.traverse((o) => {
    if (CURTAIN_RE.test(o.name)) curtain.push(o);
  });
  const scene = dog.root.parent;
  if (dog.activity === 'peek' && scene) {
    dog.root.rotation.y = dog.facing;
    dog.root.updateMatrixWorld(true);
    for (const part of curtain) {
      scene.attach(part);
      roundProps.push(part);
    }
  } else {
    for (const part of curtain) part.visible = false;
  }
  addSunLimbs(model);
  if (dog.activity === 'music') addHeadphones(model);
  const props = addProps(model);

  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction[]>();
  for (const [name, clips] of clipLibrary!) {
    actions.set(
      name,
      clips.map((clip) => {
        const a = mixer.clipAction(clip);
        a.enabled = true;
        return a;
      }),
    );
  }
  const fidgets = new Map<FidgetKind, THREE.AnimationAction>();
  for (const [kind, clip] of fidgetLibrary!) {
    const a = mixer.clipAction(clip);
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = false;
    fidgets.set(kind, a);
  }

  // 告訴狗的邏輯：這些動作要花多久
  dog.peekLen = clipLength(actions, 'fake');
  dog.getUpHold = GETUP_LEN;

  const [lo, hi] = fidgetInterval;
  const e: ArtDog = {
    dog,
    model,
    mixer,
    actions,
    fidgets,
    props,
    current: '',
    prev: dog.pos.clone(),
    prevState: dog.state,
    phase: '',
    leaving: 0,
    exiting: false,
    looking: false,
    wasPeeking: false,
    popT: -1,
    popAmp: 0,
    // 開局時大家錯開，不要同時做小動作
    fidgetT: Math.min(lo, 3) + Math.random() * hi,
    phaseT: 0,
    index,
    modelKey: key + '.glb',
  };
  entries.push(e);
  byDog.set(dog, e);
}

/** 這一局留在場上、不跟著狗移動的東西（玩具球、院子裡的狗窩墊、躲貓貓的窗簾）。 */
const roundProps: THREE.Object3D[] = [];

/**
 * 方塊狗的活動道具。美術狗自己有書、鍋鏟這些，所以大多藏起來；
 * 玩具球和院子裡睡覺用的墊子美術沒有做，留在原地當擺設（不跟著狗跑）。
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

/** 聽音樂的狗：藏起書和眼鏡，從 music.glb 把耳機複製到 Head。 */
function addHeadphones(model: THREE.Object3D) {
  model.traverse((o) => {
    if (BOOK_GLASSES_RE.test(o.name)) o.visible = false;
  });
  const head = model.getObjectByName('Head');
  if (!head || head.getObjectByName('Headphones')) return;
  const src = loadedModels!.get('music')!.scene.getObjectByName('Headphones');
  if (src) head.add(src.clone(true));
}

/** 從 sunbathe.glb 把曬太陽的四肢複製到 Body。平常縮放為 0，由動畫決定何時出現。 */
function addSunLimbs(model: THREE.Object3D) {
  const body = model.getObjectByName('Body');
  if (!body || body.getObjectByName('UA0')) return;
  const src = loadedModels!.get('sunbathe')!.scene;
  for (const name of SUN_LIMBS) {
    const limb = src.getObjectByName(name);
    if (!limb) continue;
    const copy = limb.clone(true);
    copy.scale.set(0, 0, 0);
    body.add(copy);
  }
}

interface ActivityClips {
  enter?: string;
  loop: string;
  exit?: string;
}

const ACTIVITY_CLIPS: Record<string, ActivityClips> = {
  cook: { enter: 'cook_enter', loop: 'cook', exit: 'cook_exit' },
  read: { enter: 'read_enter', loop: 'read_music', exit: 'read_exit' },
  // 玩玩具的活動接到跳舞
  toy: { enter: 'dance_enter', loop: 'dance', exit: 'dance_exit' },
  sun: { enter: 'sun_enter', loop: 'sunbathe', exit: 'sun_exit' },
  peek: { enter: 'peek_enter', loop: 'peek', exit: 'peek_exit' },
  // 循環必須是 music，不要用 read_music
  music: { enter: 'music_enter', loop: 'music', exit: 'music_exit' },
  sleep: { enter: 'sleep_enter', loop: 'sleep', exit: 'sleep_exit' },
  toilet: { enter: 'toilet_enter', loop: 'toilet', exit: 'toilet_exit' },
  tv: { enter: 'tv_enter', loop: 'tv', exit: 'tv_exit' },
};
/** 被嚇跑過的狗安定下來後不再做原本的活動，只會緊張地張望。 */
const NERVOUS: ActivityClips = { loop: 'nervous' };

function clipsFor(dog: Dog): ActivityClips | null {
  if (dog.displaced) return NERVOUS;
  return ACTIVITY_CLIPS[dog.activity] ?? null;
}

/** 曬太陽的動作自己會把狗抬到躺椅上，不用再墊高。 */
const SELF_LIFTED = new Set(['sun_enter', 'sunbathe', 'sun_exit']);
/** 結束動作播完時，模型比狗的實際位置往前多少（公尺）。之後要把位置接上。 */
const EXIT_FORWARD: Record<string, number> = { sun_exit: 1.75 };

const FADE = 0.16;
const LEAVE_LEN = 1.27;

function clipLength(actions: Map<string, THREE.AnimationAction[]>, name: string) {
  const acts = actions.get(name) || [];
  return acts.length ? Math.max(...acts.map((a) => a.getClip().duration)) : 0;
}

function clipDone(e: ArtDog, name: string) {
  const acts = e.actions.get(name) || [];
  if (!acts.length) return true;
  const dur = Math.max(...acts.map((a) => a.getClip().duration));
  return acts.some((a) => a.time >= dur - 0.03) || acts.every((a) => !a.isRunning());
}

/** 把一組 clip 停在第一格。 */
function holdAtStart(e: ArtDog, name: string) {
  for (const a of e.actions.get(name) || []) {
    a.paused = true;
    a.time = 0;
  }
}

/** 換動作。fade 秒內從上一個動作過渡過來。 */
function play(e: ArtDog, name: string, loop: boolean, fade = FADE, speed = 1) {
  if (e.current === name) return;
  for (const [key, acts] of e.actions) {
    if (key === name) continue;
    for (const a of acts) {
      if (!a.enabled || (!a.isRunning() && !a.paused)) continue;
      if (fade > 0) a.fadeOut(fade);
      else a.stop();
    }
  }
  for (const a of e.actions.get(name) || []) {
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

  if (dog.state === 'ko') {
    // 真昏迷：播 ko 一次並停在最後姿勢
    play(e, 'ko', false, 0.1);
    e.looking = false;
    setPhase(e, '');
  } else if (dog.state === 'fake') {
    // 裝昏迷：停在 fake 的起始姿勢，偷看時播一次睜眼轉頭
    if (e.prevState !== 'fake') {
      e.looking = false;
      e.wasPeeking = false;
      play(e, 'fake', false, 0.1);
      holdAtStart(e, 'fake');
      setPhase(e, '');
    }
    const peeking = dog.peeking > 0;
    if (peeking && !e.wasPeeking) {
      e.looking = true;
      for (const a of e.actions.get('fake') || []) {
        a.paused = false;
        a.time = 0;
        a.play();
      }
    } else if (!peeking && e.looking) {
      e.looking = false;
      holdAtStart(e, 'fake');
    }
    e.wasPeeking = peeking;
  } else {
    updateActive(e, dog, dt, moved);
  }

  e.prevState = dog.state;
  // 下一次被嚇到時，結束動作要播多久
  const clips = clipsFor(dog);
  dog.exitHold = dog.state === 'idle' && clips?.exit && (e.phase === 'enter' || e.phase === 'loop') ? clipLength(e.actions, clips.exit) : 0;

  e.mixer.update(dt);
  applyTransform(e, dt);
  updateProps(e);
}

/** 活著的狗：走過去 → 開始 → 循環 → 結束 → 離開。 */
function updateActive(e: ArtDog, dog: Dog, dt: number, moved: boolean) {
  const clips = clipsFor(dog);
  const atHome = dog.home.distanceTo(dog.pos) <= 0.45;

  if (dog.state === 'flee' && e.prevState === 'idle') {
    // 正在做活動時被嚇到：先播該活動的結束動作，再離開
    if (clips?.exit && (e.phase === 'enter' || e.phase === 'loop')) {
      e.exiting = true;
      setPhase(e, 'exit');
      e.leaving = 0;
    } else {
      e.exiting = false;
      e.leaving = LEAVE_LEN;
      setPhase(e, '');
    }
  } else if (dog.state === 'flee' && e.prevState === 'fake') {
    // 裝昏迷的狗爬起來溜走
    e.exiting = false;
    e.leaving = 0;
    setPhase(e, '');
  }
  if (dog.state !== 'flee') e.exiting = false;

  if (dog.state === 'flee' && e.exiting && clips?.exit) {
    play(e, clips.exit, false);
    if (dog.holdT <= 0 || clipDone(e, clips.exit)) {
      // 結束動作把模型帶到別的地方（曬太陽是從躺椅跳下來）：把狗的位置接上去
      const forward = EXIT_FORWARD[clips.exit];
      if (forward) {
        dog.pos.x += Math.sin(dog.facing) * forward;
        dog.pos.z += Math.cos(dog.facing) * forward;
        e.prev.copy(dog.pos);
      }
      dog.holdT = 0;
      e.exiting = false;
      setPhase(e, '');
      e.leaving = LEAVE_LEN;
      play(e, 'leave', false, 0);
    }
    return;
  }

  if (dog.state === 'flee') {
    if (dog.holdT > 0) {
      // 還在原地爬起來
      play(e, 'walk', true, GETUP_LEN * 0.8, 1.5);
    } else if (e.leaving > 0) {
      play(e, 'leave', false);
      e.leaving -= dt;
    } else {
      play(e, 'walk', true, FADE, 1.5);
    }
    setPhase(e, '');
    return;
  }
  e.leaving = 0;

  if (dog.state === 'pant') {
    play(e, 'pant', true, 0.2);
    setPhase(e, '');
    return;
  }

  // idle
  if (moved || !atHome) {
    play(e, 'walk_to_act', true);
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
  let y = SELF_LIFTED.has(e.current) ? 0 : dog.lift;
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
  e.model.position.set(0, y, 0);
  e.model.rotation.set(0, 0, 0);
  e.model.scale.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6);
}

function updateProps(e: ArtDog) {
  if (!e.props) return;
  const c = e.current;
  e.props.newspaper.visible = c === 'toilet' || c === 'toilet_enter';
  e.props.remote.visible = c === 'tv' || c === 'tv_enter';
  const snoring = c === 'sleep';
  e.props.bubble.visible = snoring;
  if (snoring) {
    // 鼻涕泡泡：跟著呼吸慢慢吹大，破掉再重來
    const u = (e.phaseT % 3) / 3;
    const s = u < 0.9 ? 0.25 + 1.1 * u : 0.01;
    e.props.bubble.scale.setScalar(s);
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
  const action = e.actions.get(e.current)?.[0];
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
    model: e.modelKey,
    looking: e.looking,
  }));
