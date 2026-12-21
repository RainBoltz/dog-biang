import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneModel } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Dog, DogState } from './dog';
import type { Collider, World } from './world';

const artParam = new URLSearchParams(location.search).get('art');
/** 預設就是美術版。?art=0 退回舊的方塊場景和方塊狗。 */
export const ART_ENABLED = artParam !== '0';
/** ?art=1：強制這一局出現曬太陽、聽音樂、躲貓貓，方便檢查。 */
export const ART_SHOWCASE = artParam === '1';

const loader = new GLTFLoader();
const sceneCache = new Map<string, Promise<THREE.Group>>();

function loadModel(url: string) {
  let p = sceneCache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then((g) => g.scene);
    sceneCache.set(url, p);
  }
  return p;
}

/** 只有名稱符合這個規則的網格才變成實心碰撞。 */
const SOLID_RE =
  /^(N|W|S\d*|E\d*|D\d*|H\d*|BedDiv|LivDiv|Counter[AB]|Fridge|Tub|ToiletBase|ToiletTank|SinkCab|DoubleBed|Headboard|Wardrobe|SingleBed|Bookshelf\w*|Desk|Sofa|SofaArm[LR]|SofaBack|TVStand|Suitcase|DogHouse|Trunk|LoungeSeat|LoungeBack|ChairSeat|ChairBack|LampPole|Pole[AB]|MailPost|Nightstand|GuestNight|GuestHead|Coffee|YardTable)$/;
const FENCE_RE = /^(Pk|Py|Rail)/;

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

/** 沒有指定模型的活動，依出場順序輪流用這幾隻。 */
const DOG_MODELS = ['dog_base.glb', 'dog_cook.glb', 'dog_read.glb', 'dog_rich.glb', 'dog_peek.glb', 'dog_zoom.glb'];

function modelFor(dog: Dog, index: number) {
  if (dog.activity === 'sun') return 'dog_rich.glb';
  if (dog.activity === 'peek') return 'dog_peek.glb';
  if (dog.activity === 'music' || dog.activity === 'read') return 'dog_read.glb';
  return DOG_MODELS[index % DOG_MODELS.length];
}

/** 載入美術場景和狗，重建碰撞。每一局開始時呼叫。 */
export async function loadArt(world: World, dogs: Dog[]) {
  if (!ART_ENABLED) return;
  entries.length = 0;
  const old = world.scene.getObjectByName('artScene');
  if (old) world.scene.remove(old);

  try {
    const scene = (await loadModel('./models/house_scene.glb')).clone(true);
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
    if (colliders.length) world.colliders.splice(0, world.colliders.length, ...colliders);
    (window as unknown as { __artColliders: Collider[] }).__artColliders = world.colliders;
  } catch (err) {
    console.warn('art scene failed', err);
  }

  await Promise.all(
    dogs.map(async (dog, index) => {
      try {
        const key = modelFor(dog, index);
        const model = cloneModel(await loadModel('./models/' + key));
        model.name = 'artDog';
        dog.body.visible = false;
        if (dog.prop) dog.prop.visible = false;
        dog.root.add(model);
        // 窗簾零件只有躲貓貓才顯示
        if (dog.activity !== 'peek') {
          model.traverse((o) => {
            if (/^(CurtainPleat|Rod)/.test(o.name)) o.visible = false;
          });
        }
        await addSunLimbs(model);
        if (dog.activity === 'music') await addHeadphones(model);
        await registerDog(dog, model, index, key);
      } catch (err) {
        console.warn('art dog failed', err);
      }
    }),
  );
}

/** 曬太陽需要的擬人四肢，一般狗模型裡沒有。 */
const SUN_LIMBS = ['FA0', 'FA1', 'FT2', 'FT3', 'HP0', 'HP1', 'SH2', 'SH3', 'TH2', 'TH3', 'UA0', 'UA1'];
/** 聽音樂的狗要藏起來的書和眼鏡。 */
const BOOK_GLASSES_RE = /^(Cover|Page|Glasses|Bridge|Temple)/;

/** 聽音樂的狗：藏起書和眼鏡，從 music.glb 把耳機複製到 Head。 */
async function addHeadphones(model: THREE.Object3D) {
  model.traverse((o) => {
    if (BOOK_GLASSES_RE.test(o.name)) o.visible = false;
  });
  const head = model.getObjectByName('Head');
  if (!head || head.getObjectByName('Headphones')) return;
  const src = (await loadModel('./models/music.glb')).getObjectByName('Headphones');
  if (src) head.add(src.clone(true));
}

/** 從 sunbathe.glb 把曬太陽的四肢複製到 Body。平常縮放為 0，由動畫決定何時出現。 */
async function addSunLimbs(model: THREE.Object3D) {
  const body = model.getObjectByName('Body');
  if (!body || body.getObjectByName('UA0')) return;
  const src = await loadModel('./models/sunbathe.glb');
  for (const name of SUN_LIMBS) {
    const limb = src.getObjectByName(name);
    if (!limb) continue;
    const copy = limb.clone(true);
    copy.scale.set(0, 0, 0);
    body.add(copy);
  }
}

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

/** 每個 glb 裡是一組逐節點的 clip，要一起播。 */
async function loadClips() {
  const l = new GLTFLoader();
  const map = new Map<string, THREE.AnimationClip[]>();
  await Promise.all(
    CLIP_FILES.map(async (name) => {
      const gltf = await l.loadAsync('./models/' + name + '.glb');
      const clips = gltf.animations.map((src) => {
        const clip = src.clone();
        // leave 會把狗往前推約 1.2 m；位置由遊戲移動負責，所以拿掉。
        // 躲貓貓的開始和結束會把狗移進窗簾，那段 Dog.position 要保留。
        if (name === 'leave') clip.tracks = clip.tracks.filter((t) => t.name !== 'Dog.position');
        return clip;
      });
      map.set(name, clips);
    }),
  );
  return map;
}

interface ArtDog {
  dog: Dog;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction[]>;
  current: string;
  prev: THREE.Vector3;
  prevState: DogState;
  leaving: number;
  index: number;
  lookWait: number;
  looking: boolean;
  modelKey: string;
  phase: '' | 'enter' | 'loop' | 'exit';
  exiting: boolean;
}

const entries: ArtDog[] = [];
let clipLibrary: Map<string, THREE.AnimationClip[]> | null = null;

async function registerDog(dog: Dog, model: THREE.Object3D, index: number, modelKey: string) {
  if (!clipLibrary) clipLibrary = await loadClips();
  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction[]>();
  for (const [name, clips] of clipLibrary) {
    actions.set(
      name,
      clips.map((clip) => {
        const a = mixer.clipAction(clip);
        a.enabled = true;
        return a;
      }),
    );
  }
  entries.push({
    dog,
    model,
    mixer,
    actions,
    current: '',
    prev: dog.pos.clone(),
    prevState: dog.state,
    leaving: 0,
    index,
    lookWait: 3 + Math.random() * 3,
    looking: false,
    modelKey,
    phase: '',
    exiting: false,
  });
}

interface ActivityClips {
  enter: string;
  loop: string;
  exit: string;
}

/** 活動的開始／循環／結束。睡覺、上廁所、看電視還沒有專屬動作。 */
function clipsFor(dog: Dog): ActivityClips | null {
  switch (dog.activity) {
    case 'cook':
      return { enter: 'cook_enter', loop: 'cook', exit: 'cook_exit' };
    case 'read':
      return { enter: 'read_enter', loop: 'read_music', exit: 'read_exit' };
    case 'toy':
      return { enter: 'dance_enter', loop: 'dance', exit: 'dance_exit' };
    case 'sun':
      return { enter: 'sun_enter', loop: 'sunbathe', exit: 'sun_exit' };
    case 'peek':
      return { enter: 'peek_enter', loop: 'peek', exit: 'peek_exit' };
    case 'music':
      return { enter: 'music_enter', loop: 'music', exit: 'music_exit' };
    default:
      return null;
  }
}

function clipDone(e: ArtDog, name: string) {
  const acts = e.actions.get(name) || [];
  if (!acts.length) return true;
  const dur = Math.max(...acts.map((a) => a.getClip().duration));
  return acts.some((a) => a.time >= dur - 0.03) || acts.every((a) => !a.isRunning());
}

/** 停掉所有動畫，回到站姿。 */
function resetPose(e: ArtDog) {
  if (e.current === '') return;
  for (const acts of e.actions.values()) for (const a of acts) a.stop();
  e.mixer.stopAllAction();
  e.model.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.skeleton) sm.skeleton.pose();
  });
  e.current = '';
}

/** 把一組 clip 停在第一格。 */
function holdAtStart(e: ArtDog, name: string) {
  for (const a of e.actions.get(name) || []) {
    a.paused = true;
    a.time = 0;
  }
  e.mixer.update(0);
}

function play(e: ArtDog, name: string, loop: boolean) {
  if (e.current === name) return;
  for (const acts of e.actions.values()) for (const a of acts) a.stop();
  for (const a of e.actions.get(name) || []) {
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    a.clampWhenFinished = !loop;
    a.play();
  }
  e.current = name;
}

/** 依狗的狀態切換動畫。每一幀呼叫。 */
export function updateArt(dt: number) {
  if (!ART_ENABLED) return;
  for (const e of entries) {
    const dog = e.dog;
    const moved = dog.pos.distanceTo(e.prev) > 0.01;
    e.prev.copy(dog.pos);
    e.model.rotation.set(0, 0, 0);
    e.model.position.set(0, 0, 0);

    // 真昏迷：播 ko 一次並停在最後姿勢
    if (dog.state === 'ko') {
      play(e, 'ko', false);
      e.looking = false;
      e.prevState = dog.state;
      e.mixer.update(dt);
      continue;
    }

    // 裝昏迷：停在 fake 的起始姿勢，每隔幾秒播一次睜眼轉頭
    if (dog.state === 'fake') {
      if (e.prevState !== 'fake') {
        e.lookWait = 3 + Math.random() * 3;
        e.looking = false;
        play(e, 'fake', false);
        holdAtStart(e, 'fake');
      }
      if (e.looking) {
        e.mixer.update(dt);
        const acts = e.actions.get('fake') || [];
        if (acts.length > 0 && acts.every((a) => a.time >= a.getClip().duration - 0.02 || !a.isRunning())) {
          e.looking = false;
          holdAtStart(e, 'fake');
          e.lookWait = 3 + Math.random() * 3;
        }
      } else {
        e.lookWait -= dt;
        if (e.lookWait <= 0) {
          e.looking = true;
          play(e, 'fake', false);
          for (const a of e.actions.get('fake') || []) {
            a.paused = false;
            a.time = 0;
            a.play();
          }
        }
      }
      e.prevState = dog.state;
      continue;
    }

    const clips = clipsFor(dog);
    const atHome = dog.home.distanceTo(dog.pos) <= 0.45;

    // 正在做活動時被嚇到：先播結束動作，再離開
    if (e.prevState === 'idle' && dog.state === 'flee') {
      if (clips && (e.phase === 'enter' || e.phase === 'loop')) {
        e.exiting = true;
        e.phase = 'exit';
        e.leaving = 0;
      } else {
        e.exiting = false;
        e.leaving = 1.27;
      }
    }
    e.prevState = dog.state;

    if (dog.state === 'flee' && e.exiting && clips) {
      play(e, clips.exit, false);
      e.mixer.update(dt);
      if (clipDone(e, clips.exit)) {
        e.exiting = false;
        e.phase = '';
        e.leaving = 1.27;
      }
    } else if (e.leaving > 0 && dog.state === 'flee') {
      play(e, 'leave', false);
      e.leaving -= dt;
      e.mixer.update(dt);
    } else {
      e.leaving = 0;
      if (dog.state !== 'flee') e.exiting = false;
      if (dog.state === 'flee' || (dog.state === 'idle' && (moved || !atHome))) {
        play(e, dog.state === 'idle' ? 'walk_to_act' : 'walk', true);
        e.phase = '';
      } else if (dog.state === 'pant') {
        play(e, 'walk', true);
        e.phase = '';
      } else if (clips) {
        if (e.phase !== 'enter' && e.phase !== 'loop') {
          e.phase = 'enter';
          e.current = '';
          play(e, clips.enter, false);
        }
        if (e.phase === 'enter') {
          e.mixer.update(dt);
          if (clipDone(e, clips.enter)) {
            e.phase = 'loop';
            play(e, clips.loop, true);
          }
          continue;
        }
        play(e, clips.loop, true);
      } else {
        e.phase = '';
        resetPose(e);
      }
      e.mixer.update(dt);
    }
  }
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
