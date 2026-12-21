import * as THREE from 'three';

/**
 * 用程式產生的狗動作。
 *
 * 狗的模型沒有骨架，是一層一層的節點（Body › Head / Leg0–3 / Tail…），
 * Blender 匯出的動畫也是逐節點的 track，所以這裡直接對同樣的節點名稱寫 track。
 * 補上美術還沒做的：睡覺、上廁所、看電視，以及喘氣、緊張、日常小動作。
 */

type V3 = [number, number, number];

/** 一個姿勢。角度都是度；沒寫的部位就是站姿。 */
export interface Pose {
  /** Body 的位移（公尺）。 */
  bodyPos?: V3;
  /** Body 的旋轉。x 為負＝上半身往後仰（站起來）。 */
  bodyRot?: V3;
  /** Head 相對站姿的位移。 */
  headPos?: V3;
  headRot?: V3;
  /** 四隻腳的旋轉：0 左前、1 右前、2 左後、3 右後。x 為負＝往前抬。 */
  legs?: [V3, V3, V3, V3];
  /** 尾巴。x 為負＝往下夾，y＝左右搖。 */
  tailRot?: V3;
  /** 眼睛張開的程度 0–1。 */
  eyes?: number;
  /** 舌頭伸出來的程度 0–1。 */
  tongue?: number;
}

/** 站姿下各節點的數值，從實際模型讀出來。 */
export interface Rest {
  headPos: THREE.Vector3;
  eyeScale: THREE.Vector3;
  tonguePos: THREE.Vector3;
  tongueScale: THREE.Vector3;
}

export function readRest(model: THREE.Object3D): Rest {
  const get = (name: string) => model.getObjectByName(name);
  return {
    headPos: get('Head')?.position.clone() ?? new THREE.Vector3(0, 0.66, 0.36),
    eyeScale: get('EyeL')?.scale.clone() ?? new THREE.Vector3(0.04, 0.05, 0.03),
    tonguePos: get('Tongue')?.position.clone() ?? new THREE.Vector3(0, -0.12, 0.27),
    tongueScale: get('Tongue')?.scale.clone() ?? new THREE.Vector3(0.05, 0.01, 0.06),
  };
}

const FPS = 24;
const TAU = Math.PI * 2;
const Z3: V3 = [0, 0, 0];
const sin = (turns: number) => Math.sin(turns * TAU);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
/** t 在 [a, b] 之間時是 1，兩端各用 edge 秒淡入淡出。 */
const windowed = (t: number, a: number, b: number, edge = 0.15) => ease((t - a) / edge) * ease((b - t) / edge);

const euler = new THREE.Euler();
const quat = new THREE.Quaternion();

function fullPose(p: Pose): Required<Pose> {
  return {
    bodyPos: p.bodyPos ?? Z3,
    bodyRot: p.bodyRot ?? Z3,
    headPos: p.headPos ?? Z3,
    headRot: p.headRot ?? Z3,
    legs: p.legs ?? [Z3, Z3, Z3, Z3],
    tailRot: p.tailRot ?? Z3,
    eyes: p.eyes ?? 1,
    tongue: p.tongue ?? 0,
  };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerp3 = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

function mixPose(a: Pose, b: Pose, k: number): Pose {
  const A = fullPose(a);
  const B = fullPose(b);
  return {
    bodyPos: lerp3(A.bodyPos, B.bodyPos, k),
    bodyRot: lerp3(A.bodyRot, B.bodyRot, k),
    headPos: lerp3(A.headPos, B.headPos, k),
    headRot: lerp3(A.headRot, B.headRot, k),
    legs: [0, 1, 2, 3].map((i) => lerp3(A.legs[i], B.legs[i], k)) as [V3, V3, V3, V3],
    tailRot: lerp3(A.tailRot, B.tailRot, k),
    eyes: lerp(A.eyes, B.eyes, k),
    tongue: lerp(A.tongue, B.tongue, k),
  };
}

/** 把隨時間變化的姿勢取樣成一個 AnimationClip。 */
function bake(name: string, duration: number, rest: Rest, poseAt: (t: number) => Pose): THREE.AnimationClip {
  const n = Math.max(2, Math.round(duration * FPS) + 1);
  const times: number[] = [];
  const ch = {
    bodyPos: [] as number[],
    bodyRot: [] as number[],
    headPos: [] as number[],
    headRot: [] as number[],
    leg: [[], [], [], []] as number[][],
    tail: [] as number[],
    eye: [] as number[],
    tonguePos: [] as number[],
    tongueScale: [] as number[],
  };
  const pushQuat = (arr: number[], r: V3) => {
    euler.set(THREE.MathUtils.degToRad(r[0]), THREE.MathUtils.degToRad(r[1]), THREE.MathUtils.degToRad(r[2]), 'XYZ');
    quat.setFromEuler(euler);
    arr.push(quat.x, quat.y, quat.z, quat.w);
  };
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * duration;
    const p = fullPose(poseAt(t));
    times.push(t);
    ch.bodyPos.push(...p.bodyPos);
    pushQuat(ch.bodyRot, p.bodyRot);
    ch.headPos.push(rest.headPos.x + p.headPos[0], rest.headPos.y + p.headPos[1], rest.headPos.z + p.headPos[2]);
    pushQuat(ch.headRot, p.headRot);
    for (let l = 0; l < 4; l++) pushQuat(ch.leg[l], p.legs[l]);
    pushQuat(ch.tail, p.tailRot);
    const open = 0.16 + 0.84 * clamp01(p.eyes);
    ch.eye.push(rest.eyeScale.x, rest.eyeScale.y * open, rest.eyeScale.z);
    const out = clamp01(p.tongue);
    ch.tonguePos.push(rest.tonguePos.x, rest.tonguePos.y - 0.035 * out, rest.tonguePos.z + 0.03 * out);
    ch.tongueScale.push(rest.tongueScale.x * (1 + 0.2 * out), rest.tongueScale.y * (1 + out), rest.tongueScale.z * (1 + 0.9 * out));
  }
  const tracks: THREE.KeyframeTrack[] = [
    new THREE.VectorKeyframeTrack('Body.position', times, ch.bodyPos),
    new THREE.QuaternionKeyframeTrack('Body.quaternion', times, ch.bodyRot),
    new THREE.VectorKeyframeTrack('Head.position', times, ch.headPos),
    new THREE.QuaternionKeyframeTrack('Head.quaternion', times, ch.headRot),
    new THREE.QuaternionKeyframeTrack('Leg0.quaternion', times, ch.leg[0]),
    new THREE.QuaternionKeyframeTrack('Leg1.quaternion', times, ch.leg[1]),
    new THREE.QuaternionKeyframeTrack('Leg2.quaternion', times, ch.leg[2]),
    new THREE.QuaternionKeyframeTrack('Leg3.quaternion', times, ch.leg[3]),
    new THREE.QuaternionKeyframeTrack('Tail.quaternion', times, ch.tail),
    new THREE.VectorKeyframeTrack('EyeL.scale', times, ch.eye),
    new THREE.VectorKeyframeTrack('EyeR.scale', times, ch.eye),
    new THREE.VectorKeyframeTrack('Tongue.position', times, ch.tonguePos),
    new THREE.VectorKeyframeTrack('Tongue.scale', times, ch.tongueScale),
  ];
  return new THREE.AnimationClip(name, duration, tracks);
}

// ── 姿勢 ────────────────────────────────────────────────

const STAND: Pose = {};

/** 睡覺：趴著、四肢攤開、下巴貼地、閉眼。偶爾夢到在跑步，腳會划幾下。循環 6 秒。 */
export const SLEEP_LEN = 6;
function sleepPose(t: number): Pose {
  const breath = sin(t / 3);
  const dream = windowed(t, 4.1, 5.5, 0.25);
  const paddle = sin(t * 5.5) * 16 * dream;
  const twitch = windowed(t, 1.6, 2.0, 0.08);
  return {
    bodyPos: [0, -0.17 + 0.012 * breath, 0],
    bodyRot: [0, 0, 3 + 1.2 * breath],
    headPos: [0.02, -0.26 + 0.008 * breath, 0.1],
    headRot: [10, 0, 10 + 3 * twitch],
    legs: [
      [-80 + paddle, 0, -14],
      [-80 - paddle, 0, 14],
      [78 - paddle, 0, 12],
      [78 + paddle, 0, -12],
    ],
    tailRot: [-18, 22 * twitch * sin(t * 4) + 10 * dream * sin(t * 6), 0],
    eyes: 0,
    tongue: 0.25 * dream,
  };
}

/** 上廁所：像人一樣坐在馬桶上，前腳捧著報紙，用力時發抖瞇眼，解放後搖尾巴。循環 4.8 秒。 */
export const TOILET_LEN = 4.8;
function toiletPose(t: number): Pose {
  const strain = windowed(t, 0.5, 2.6, 0.35);
  const relief = windowed(t, 2.8, 4.4, 0.3);
  const shiver = sin(t * 13) * strain;
  const read = sin(t / TOILET_LEN);
  const kick = sin(t * 1.25) * 12 * (1 - strain);
  return {
    bodyPos: [0, 0.3 + 0.012 * shiver - 0.02 * relief, 0.45],
    bodyRot: [-55 + 5 * strain - 3 * relief, 0, 1.8 * shiver],
    headRot: [72 + 12 * strain - 16 * relief, 12 * read * (1 - strain), 4 * shiver],
    legs: [
      [-38 + 2 * shiver, 0, 6],
      [-38 - 2 * shiver, 0, -6],
      [-35 + kick - 8 * strain, 0, -8],
      [-35 - kick - 8 * strain, 0, 8],
    ],
    tailRot: [-10 * strain, 30 * relief * sin(t * 4), 0],
    eyes: 1 - 0.85 * strain,
    tongue: 0.9 * relief,
  };
}

/** 看電視：癱坐著、後腳伸直，右前腳拿遙控器對著電視按，看到好笑的會仰頭大笑。循環 6 秒。 */
export const TV_LEN = 6;
function tvPose(t: number): Pose {
  const press = windowed(t, 1.0, 1.25, 0.08) + windowed(t, 1.5, 1.75, 0.08);
  const laugh = windowed(t, 3.0, 5.2, 0.25);
  const bounce = Math.abs(sin(t * 4.5)) * laugh;
  const stare = 1 - laugh;
  return {
    bodyPos: [0, 0.24 + 0.035 * bounce, 0.38],
    bodyRot: [-66 - 8 * laugh, 0, 3 * sin(t * 2.25) * laugh],
    headRot: [70 - 26 * laugh + 4 * bounce, 6 * sin(t / 3) * stare, 6 * sin(t * 2.25) * laugh],
    legs: [
      [-26 - 20 * laugh * bounce, 0, 22],
      [-24 - 14 * press, 0, -8],
      [-24 + 10 * bounce, 0, -12],
      [-24 + 10 * (laugh - bounce), 0, 12],
    ],
    tailRot: [0, 32 * laugh * sin(t * 4.5), 0],
    eyes: 1 - 0.8 * laugh,
    tongue: laugh,
  };
}

/** 喘氣：站著、頭低低、舌頭伸出來、身體快速起伏。循環 0.5 秒。 */
export const PANT_LEN = 0.5;
function pantPose(t: number): Pose {
  const huff = sin(t / 0.25);
  return {
    bodyPos: [0, -0.02 + 0.014 * huff, 0],
    bodyRot: [5, 0, 0],
    headRot: [16 + 5 * huff, 0, 0],
    legs: [
      [0, 0, -7],
      [0, 0, 7],
      [0, 0, -5],
      [0, 0, 5],
    ],
    tailRot: [-25, 0, 0],
    eyes: 0.55,
    tongue: 0.75 + 0.25 * huff,
  };
}

/** 緊張：被嚇跑後安定下來，壓低身體、夾著尾巴發抖，頭左右張望。循環 3 秒。 */
export const NERVOUS_LEN = 3;
function nervousPose(t: number): Pose {
  const scan = Math.tanh(2.5 * sin(t / NERVOUS_LEN)) / Math.tanh(2.5);
  const shiver = sin(t * 11);
  return {
    bodyPos: [0, -0.045, 0],
    bodyRot: [6, 0, 1.6 * shiver],
    headRot: [6, 40 * scan, 0],
    legs: [
      [9, 0, -5],
      [9, 0, 5],
      [-9, 0, -4],
      [-9, 0, 4],
    ],
    tailRot: [-55, 3 * shiver, 0],
    eyes: 1,
    tongue: 0,
  };
}

/** 裝昏迷的狗爬起來：先四腳撐起、左右偷看一下。 */
export const GETUP_LEN = 0.45;

// ── 日常小動作（疊加在目前的動作上）──────────────────────

export type FidgetKind = 'look' | 'wag' | 'sneeze';
export const FIDGET_KINDS: FidgetKind[] = ['look', 'wag', 'sneeze'];

function fidgetPose(kind: FidgetKind, t: number): Pose {
  switch (kind) {
    case 'look': {
      // 左看看、右看看
      const k = windowed(t, 0, 1.8, 0.3);
      return { headRot: [0, 42 * sin(t / 1.8) * k, 0] };
    }
    case 'wag': {
      const k = windowed(t, 0, 1.4, 0.2);
      return { tailRot: [0, 38 * sin(t * 6) * k, 0], bodyRot: [0, 0, 3.5 * sin(t * 6) * k] };
    }
    case 'sneeze': {
      // 仰頭蓄力，再猛地往前一噴
      const wind = ease(t / 0.55) * (1 - ease((t - 0.55) / 0.07));
      const snap = ease((t - 0.55) / 0.07) * (1 - ease((t - 0.7) / 0.4));
      return { headRot: [-24 * wind + 30 * snap, 0, 0], bodyPos: [0, 0.05 * snap, 0], eyes: 1 - snap };
    }
  }
}
const FIDGET_LEN: Record<FidgetKind, number> = { look: 1.8, wag: 1.4, sneeze: 1.15 };

// ── 組裝 ────────────────────────────────────────────────

/** 從站姿進入活動：一邊過渡到活動姿勢，一邊小跳一下。 */
function enterClip(name: string, rest: Rest, dur: number, target: Pose, hop = 0.1) {
  return bake(name, dur, rest, (t) => {
    const u = t / dur;
    const p = fullPose(mixPose(STAND, target, ease(u)));
    p.bodyPos = [p.bodyPos[0], p.bodyPos[1] + hop * Math.sin(Math.PI * u), p.bodyPos[2]];
    return p;
  });
}

/** 被嚇到跳起來：從活動姿勢彈回站姿，四腳亂揮。 */
function exitClip(name: string, rest: Rest, dur: number, from: Pose, hop = 0.22) {
  return bake(name, dur, rest, (t) => {
    const u = t / dur;
    const p = fullPose(mixPose(from, STAND, ease(u * 1.5)));
    const air = Math.sin(Math.PI * clamp01(u));
    const flail = sin(t * 9) * 28 * air;
    p.bodyPos = [p.bodyPos[0], p.bodyPos[1] + hop * air, p.bodyPos[2]];
    p.legs = [
      [p.legs[0][0] + flail, p.legs[0][1], p.legs[0][2]],
      [p.legs[1][0] - flail, p.legs[1][1], p.legs[1][2]],
      [p.legs[2][0] - flail, p.legs[2][1], p.legs[2][2]],
      [p.legs[3][0] + flail, p.legs[3][1], p.legs[3][2]],
    ];
    p.eyes = 1;
    p.headRot = [p.headRot[0] - 14 * air, p.headRot[1], p.headRot[2]];
    return p;
  });
}

export const EXTRA_CLIP_NAMES = [
  'sleep_enter',
  'sleep',
  'sleep_exit',
  'toilet_enter',
  'toilet',
  'toilet_exit',
  'tv_enter',
  'tv',
  'tv_exit',
  'pant',
  'nervous',
] as const;

/** 產生所有程式動作。回傳的格式和 glb 載入的一樣：名稱 → 一組要一起播的 clip。 */
export function buildExtraClips(rest: Rest) {
  const clips = new Map<string, THREE.AnimationClip[]>();
  const add = (c: THREE.AnimationClip) => clips.set(c.name, [c]);

  add(enterClip('sleep_enter', rest, 0.9, sleepPose(0), 0.06));
  add(bake('sleep', SLEEP_LEN, rest, sleepPose));
  add(exitClip('sleep_exit', rest, 0.6, sleepPose(0), 0.3));

  add(enterClip('toilet_enter', rest, 0.8, toiletPose(0), 0.12));
  add(bake('toilet', TOILET_LEN, rest, toiletPose));
  add(exitClip('toilet_exit', rest, 0.6, toiletPose(0), 0.2));

  add(enterClip('tv_enter', rest, 0.8, tvPose(0), 0.1));
  add(bake('tv', TV_LEN, rest, tvPose));
  add(exitClip('tv_exit', rest, 0.6, tvPose(0), 0.22));

  add(bake('pant', PANT_LEN, rest, pantPose));
  add(bake('nervous', NERVOUS_LEN, rest, nervousPose));
  return clips;
}

/** 疊加用的小動作 clip。 */
export function buildFidgetClips(rest: Rest) {
  const clips = new Map<FidgetKind, THREE.AnimationClip>();
  for (const kind of FIDGET_KINDS) {
    const clip = bake('fidget_' + kind, FIDGET_LEN[kind], rest, (t) => fidgetPose(kind, t));
    // 只留下這個小動作真的會動到的節點，其他節點不要被疊加影響
    const used: Record<FidgetKind, RegExp> = {
      look: /^Head\.quaternion$/,
      wag: /^(Tail|Body)\.quaternion$/,
      sneeze: /^(Head\.quaternion|Body\.position|Eye[LR]\.scale)$/,
    };
    clip.tracks = clip.tracks.filter((tr) => used[kind].test(tr.name));
    THREE.AnimationUtils.makeClipAdditive(clip);
    clips.set(kind, clip);
  }
  return clips;
}

// ── 道具 ────────────────────────────────────────────────

function newspaperTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f0e4';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#2b2b2b';
  g.font = '900 44px sans-serif';
  g.textAlign = 'center';
  g.fillText('狗狗日報', 128, 48);
  g.fillRect(14, 60, 228, 4);
  // 假的內文
  g.fillStyle = '#8a8478';
  for (let col = 0; col < 2; col++) {
    for (let row = 0; row < 8; row++) {
      const w = 96 - ((row * 37 + col * 13) % 30);
      g.fillRect(16 + col * 120, 78 + row * 13, w, 6);
    }
  }
  // 一根骨頭
  g.fillStyle = '#d9534f';
  g.fillRect(150, 150, 70, 12);
  for (const [x, y] of [
    [150, 148],
    [150, 164],
    [220, 148],
    [220, 164],
  ]) {
    g.beginPath();
    g.arc(x, y, 9, 0, TAU);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let propAssets: {
  paperGeo: THREE.BufferGeometry;
  paperMat: THREE.Material;
  remoteGeo: THREE.BufferGeometry;
  remoteMat: THREE.Material;
  buttonGeo: THREE.BufferGeometry;
  buttonMat: THREE.Material;
  bubbleGeo: THREE.BufferGeometry;
  bubbleMat: THREE.Material;
} | null = null;

export interface DogProps {
  /** 上廁所看的報紙，掛在 Body 上。 */
  newspaper: THREE.Object3D;
  /** 看電視的遙控器，掛在右前腳上。 */
  remote: THREE.Object3D;
  /** 睡覺的鼻涕泡泡，掛在 Head 上。 */
  bubble: THREE.Object3D;
}

/** 幫一隻狗加上程式動作要用的道具。平常都藏起來。 */
export function addProps(model: THREE.Object3D): DogProps | null {
  const body = model.getObjectByName('Body');
  const head = model.getObjectByName('Head');
  const paw = model.getObjectByName('Leg1');
  if (!body || !head || !paw) return null;
  propAssets ??= {
    paperGeo: new THREE.BoxGeometry(0.42, 0.012, 0.3),
    paperMat: new THREE.MeshLambertMaterial({ map: newspaperTexture() }),
    remoteGeo: new THREE.BoxGeometry(0.06, 0.2, 0.035),
    remoteMat: new THREE.MeshLambertMaterial({ color: '#3a3a44' }),
    buttonGeo: new THREE.BoxGeometry(0.03, 0.03, 0.01),
    buttonMat: new THREE.MeshBasicMaterial({ color: '#ff5a4d' }),
    bubbleGeo: new THREE.SphereGeometry(0.1, 12, 8),
    bubbleMat: new THREE.MeshLambertMaterial({ color: '#bfe9ff', transparent: true, opacity: 0.62, depthWrite: false }),
  };

  // 坐姿時前腳往前伸，報紙平放在兩隻前腳上（在 Body 的座標裡是一片水平的板子）
  const newspaper = new THREE.Mesh(propAssets.paperGeo, propAssets.paperMat);
  newspaper.name = 'Newspaper';
  newspaper.position.set(0, 0.07, 0.43);
  newspaper.rotation.x = -0.25;
  newspaper.visible = false;
  body.add(newspaper);

  const remote = new THREE.Group();
  remote.name = 'Remote';
  remote.add(new THREE.Mesh(propAssets.remoteGeo, propAssets.remoteMat));
  const button = new THREE.Mesh(propAssets.buttonGeo, propAssets.buttonMat);
  button.position.set(0, -0.07, 0.02);
  remote.add(button);
  remote.position.set(0, -0.33, 0.03);
  remote.visible = false;
  paw.add(remote);

  const bubble = new THREE.Mesh(propAssets.bubbleGeo, propAssets.bubbleMat);
  bubble.name = 'SnoreBubble';
  bubble.position.set(0.07, -0.02, 0.36);
  bubble.visible = false;
  head.add(bubble);

  return { newspaper, remote, bubble };
}
