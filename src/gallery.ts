import * as THREE from 'three';
import { ACTIVITY_NAMES, buildClips, type FallStyle } from './dog_clips';
import { buildCurtain, buildDog, lookFor, PROP_CLIPS, setDownFace, type DogRig, type PropName } from './dog_model';

/**
 * 狗狗展示間：把每種活動的狗排成一排，方便檢查模型和動作。
 * 不是遊戲的一部分。網址參數：?clip=名稱 讓全部的狗播同一個動作、?t=秒數 停在某個時間點、
 * ?only=活動 只看一隻、?cam=角度,俯角,距離。
 */

const query = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#f3ead8');
// 和遊戲裡一樣的燈光（含美術版的 1.6 倍）
scene.add(new THREE.HemisphereLight('#ffffff', '#88aa66', 1.1 * 1.6));
const sun = new THREE.DirectionalLight('#fff4dd', 1.4 * 1.6);
sun.position.set(8, 16, 6);
scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshLambertMaterial({ color: '#e7d3ad' }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);

interface Slot {
  activity: string;
  rig: DogRig;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  current: string;
  fall: FallStyle;
}

const clips = buildClips();
const only = query.get('only');
const activities = only ? only.split(',') : ACTIVITY_NAMES;
const slots: Slot[] = [];
const SPACING = 1.9;
const perRow = Math.min(activities.length, +(query.get('cols') || 5));

activities.forEach((activity, i) => {
  const rig = buildDog(lookFor(activity, i), activity);
  const col = i % perRow;
  const row = Math.floor(i / perRow);
  const rows = Math.ceil(activities.length / perRow);
  rig.root.position.set((col - (perRow - 1) / 2) * SPACING, 0, (row - (rows - 1) / 2) * 2.4);
  scene.add(rig.root);
  if (activity === 'peek') {
    const curtain = buildCurtain();
    curtain.position.copy(rig.root.position);
    scene.add(curtain);
  }
  const mixer = new THREE.AnimationMixer(rig.root);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const [name, clip] of clips) {
    // 別的活動的道具這隻狗身上沒有，不用綁
    const owner = ACTIVITY_NAMES.find((a) => name === a || name.startsWith(a + '_'));
    if (owner && owner !== activity) continue;
    actions.set(name, mixer.clipAction(clip));
  }
  slots.push({ activity, rig, mixer, actions, current: '', fall: i % 2 ? 'back' : 'side' });
});

let shown = 'activity';

/** 切換全部狗的動作。'activity' 表示各做各的活動。 */
function setClip(name: string) {
  shown = name;
  for (const s of slots) {
    let clip = name === 'activity' ? s.activity : name;
    if (name === 'enter' || name === 'exit') clip = s.activity + '_' + name;
    if (name === 'ko') clip = 'ko_' + s.fall;
    if (name === 'look') clip = 'ko_' + s.fall;
    for (const a of s.actions.values()) a.stop();
    const action = s.actions.get(clip);
    if (action) {
      const once = /^ko_|_enter$|_exit$/.test(clip);
      action.reset();
      action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
      action.clampWhenFinished = once;
      action.play();
    }
    if (name === 'look') s.actions.get('look_' + s.fall)?.reset().play();
    s.current = clip;
    const down = clip.startsWith('ko_');
    const peeking = name === 'look';
    setDownFace(s.rig, down, peeking);
    for (const [prop, list] of Object.entries(PROP_CLIPS)) {
      const o = s.rig.props[prop as PropName];
      if (o) o.visible = list.includes(clip);
    }
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('#bar button')) b.classList.toggle('on', b.dataset.clip === name);
}

const BUTTONS: [string, string][] = [
  ['activity', '各自的活動'],
  ['stand', '站著'],
  ['walk', '走路'],
  ['run', '逃跑'],
  ['enter', '開始活動'],
  ['exit', '被嚇到'],
  ['ko', '昏迷'],
  ['look', '裝昏迷偷看'],
  ['creep', '偷溜'],
  ['pant', '喘氣'],
  ['nervous', '緊張'],
];
const bar = document.getElementById('bar')!;
for (const [clip, label] of BUTTONS) {
  const b = document.createElement('button');
  b.textContent = label;
  b.dataset.clip = clip;
  b.onclick = () => setClip(clip);
  bar.appendChild(b);
}

// 鏡頭：繞著中心轉
const cam = { yaw: 0.5, pitch: 0.32, dist: only ? 4.2 : 11, y: 0.55 };
const camArg = query.get('cam');
if (camArg) {
  const [yaw, pitch, dist, y] = camArg.split(',').map(Number);
  if (!isNaN(yaw)) cam.yaw = yaw;
  if (!isNaN(pitch)) cam.pitch = pitch;
  if (!isNaN(dist)) cam.dist = dist;
  if (!isNaN(y)) cam.y = y;
}
function placeCamera() {
  const c = Math.cos(cam.pitch);
  camera.position.set(Math.sin(cam.yaw) * c * cam.dist, cam.y + Math.sin(cam.pitch) * cam.dist, Math.cos(cam.yaw) * c * cam.dist);
  camera.lookAt(0, cam.y, 0);
}
let drag: { x: number; y: number } | null = null;
const el = renderer.domElement;
el.addEventListener('pointerdown', (e) => (drag = { x: e.clientX, y: e.clientY }));
addEventListener('pointerup', () => (drag = null));
addEventListener('pointermove', (e) => {
  if (!drag) return;
  cam.yaw -= (e.clientX - drag.x) * 0.008;
  cam.pitch = Math.max(-0.1, Math.min(1.4, cam.pitch + (e.clientY - drag.y) * 0.006));
  drag = { x: e.clientX, y: e.clientY };
});
el.addEventListener('wheel', (e) => (cam.dist = Math.max(1.5, Math.min(30, cam.dist * (1 + e.deltaY * 0.001)))), { passive: true });

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

setClip(query.get('clip') || 'activity');
const frozen = query.get('t');
let paused = frozen !== null;
if (frozen !== null) for (const s of slots) s.mixer.update(+frozen);

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!paused) for (const s of slots) s.mixer.update(dt);
  for (const s of slots) s.rig.tongue.visible = s.rig.tongue.scale.x > 0.3;
  placeCamera();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();

/** 給截圖工具用。 */
(window as unknown as { __gallery: unknown }).__gallery = {
  setClip,
  /** 停在某個時間點。 */
  seek(t: number) {
    paused = true;
    setClip(shown);
    for (const s of slots) s.mixer.update(t);
  },
  cam,
  renderer,
  slots,
};
