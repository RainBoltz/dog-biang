import * as THREE from 'three';
import { RIG } from './dog_model';

/**
 * 狗的全部動作，用程式產生。
 *
 * 狗沒有骨架，是一層一層的節點（Dog › Body › Head / Leg0–3 / Tail…），
 * 這裡用「姿勢」描述每個時間點各節點的位置和角度，再取樣成 AnimationClip。
 * 每個 clip 都寫滿全部節點，兩個動作之間可以直接淡入淡出。
 *
 * 動作照概念圖做：擬人、誇張，遠遠看也知道牠在做什麼。
 */

type V3 = [number, number, number];

/** 道具（鍋子、書…）在某個時間點的位置和方向。 */
export interface PropPose {
  /** 相對父節點的位置。不寫就留在原位。 */
  pos?: V3;
  /** 相對父節點的旋轉（度）。 */
  rot?: V3;
  /** 在世界裡的方向（度）。不管手怎麼動，鍋子都保持水平、書都對著臉。 */
  world?: V3;
  /** world 要用：道具掛在哪個節點上。 */
  on?: 'body' | 'leg0' | 'leg1';
}

/** 一個姿勢。角度都是度；沒寫的部位就是站姿。 */
export interface Pose {
  /** 整隻狗的位移和轉向（躲貓貓、轉圈）。 */
  rootPos?: V3;
  rootRot?: V3;
  /** Body 的位移（公尺）。 */
  bodyPos?: V3;
  /** Body 的旋轉。x 為負＝上半身往後仰（站起來）。 */
  bodyRot?: V3;
  /** Head 相對站姿的位移。 */
  headPos?: V3;
  headRot?: V3;
  /** 四隻腳的旋轉：0、1 前腳（-x、+x），2、3 後腳。x 為負＝往前抬。 */
  legs?: [V3, V3, V3, V3];
  /** 尾巴。x 為負＝往下夾，y＝左右搖。 */
  tailRot?: V3;
  /** 兩隻耳朵往外張開幾度（-x 那隻、+x 那隻）。 */
  earOut?: [number, number];
  /** 耳朵往後飄幾度。 */
  earBack?: number;
  /** 眼睛：0 閉上、1 平常、1.3 瞪大。 */
  eyes?: number;
  /** 舌頭伸出來的程度 0–1。 */
  tongue?: number;
  props?: Record<string, PropPose>;
}

const FPS = 24;
const TAU = Math.PI * 2;
const Z3: V3 = [0, 0, 0];
/** 參數是「圈數」：sin(0.25) = 1。 */
const sin = (turns: number) => Math.sin(turns * TAU);
const cos = (turns: number) => Math.cos(turns * TAU);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
/** t 從 a 到 b 時由 0 平滑升到 1。 */
const ramp = (t: number, a: number, b: number) => ease((t - a) / (b - a));
/** t 在 [a, b] 之間時是 1，兩端各用 edge 秒淡入淡出。 */
const windowed = (t: number, a: number, b: number, edge = 0.15) => ease((t - a) / edge) * ease((b - t) / edge);

const euler = new THREE.Euler();
function quatOf(r: V3, out = new THREE.Quaternion()) {
  euler.set(THREE.MathUtils.degToRad(r[0]), THREE.MathUtils.degToRad(r[1]), THREE.MathUtils.degToRad(r[2]), 'XYZ');
  return out.setFromEuler(euler);
}

type FullPose = Required<Pose>;

function fullPose(p: Pose): FullPose {
  return {
    rootPos: p.rootPos ?? Z3,
    rootRot: p.rootRot ?? Z3,
    bodyPos: p.bodyPos ?? Z3,
    bodyRot: p.bodyRot ?? Z3,
    headPos: p.headPos ?? Z3,
    headRot: p.headRot ?? Z3,
    legs: p.legs ?? [Z3, Z3, Z3, Z3],
    tailRot: p.tailRot ?? Z3,
    earOut: p.earOut ?? [0, 0],
    earBack: p.earBack ?? 0,
    eyes: p.eyes ?? 1,
    tongue: p.tongue ?? 0,
    props: p.props ?? {},
  };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerp3 = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

function mixPose(a: Pose, b: Pose, k: number): Pose {
  const A = fullPose(a);
  const B = fullPose(b);
  return {
    rootPos: lerp3(A.rootPos, B.rootPos, k),
    rootRot: lerp3(A.rootRot, B.rootRot, k),
    bodyPos: lerp3(A.bodyPos, B.bodyPos, k),
    bodyRot: lerp3(A.bodyRot, B.bodyRot, k),
    headPos: lerp3(A.headPos, B.headPos, k),
    headRot: lerp3(A.headRot, B.headRot, k),
    legs: [0, 1, 2, 3].map((i) => lerp3(A.legs[i], B.legs[i], k)) as [V3, V3, V3, V3],
    tailRot: lerp3(A.tailRot, B.tailRot, k),
    earOut: [lerp(A.earOut[0], B.earOut[0], k), lerp(A.earOut[1], B.earOut[1], k)],
    earBack: lerp(A.earBack, B.earBack, k),
    eyes: lerp(A.eyes, B.eyes, k),
    tongue: lerp(A.tongue, B.tongue, k),
    // 道具不內插：有的那一邊說了算
    props: Object.keys(B.props).length ? B.props : A.props,
  };
}

const qRoot = new THREE.Quaternion();
const qBody = new THREE.Quaternion();
const qLeg = new THREE.Quaternion();
const qTmp = new THREE.Quaternion();
const vTmp = new THREE.Vector3();

/** 把隨時間變化的姿勢取樣成一個 AnimationClip。 */
function bake(name: string, duration: number, poseAt: (t: number) => Pose): THREE.AnimationClip {
  const n = Math.max(2, Math.round(duration * FPS) + 1);
  const times: number[] = [];
  const ch: Record<string, number[]> = {};
  const push = (key: string, ...v: number[]) => (ch[key] ??= []).push(...v);
  const pushQ = (key: string, q: THREE.Quaternion) => push(key, q.x, q.y, q.z, q.w);

  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * duration;
    const p = fullPose(poseAt(t));
    times.push(t);
    push('Dog.position', ...p.rootPos);
    pushQ('Dog.quaternion', quatOf(p.rootRot, qRoot));
    push('Body.position', ...p.bodyPos);
    pushQ('Body.quaternion', quatOf(p.bodyRot, qBody));
    push('Head.position', RIG.headPos.x + p.headPos[0], RIG.headPos.y + p.headPos[1], RIG.headPos.z + p.headPos[2]);
    pushQ('Head.quaternion', quatOf(p.headRot, qTmp));
    for (let l = 0; l < 4; l++) pushQ(`Leg${l}.quaternion`, quatOf(p.legs[l], qTmp));
    pushQ('Tail.quaternion', quatOf(p.tailRot, qTmp));
    pushQ('EarL.quaternion', quatOf([p.earBack, 0, -p.earOut[0]], qTmp));
    pushQ('EarR.quaternion', quatOf([p.earBack, 0, p.earOut[1]], qTmp));

    const open = 0.1 + 0.9 * clamp01(p.eyes);
    const wide = 1 + 0.6 * Math.max(0, p.eyes - 1);
    const eye = [RIG.eyeScale.x * wide, RIG.eyeScale.y * open * wide, RIG.eyeScale.z];
    push('EyeL.scale', ...eye);
    push('EyeR.scale', ...eye);

    const out = clamp01(p.tongue);
    vTmp.lerpVectors(RIG.tongueIn.pos, RIG.tongueOut.pos, out);
    push('Tongue.position', vTmp.x, vTmp.y, vTmp.z);
    const ts = lerp(RIG.tongueIn.scale, RIG.tongueOut.scale, out);
    push('Tongue.scale', ts, ts, ts);

    for (const [prop, pp] of Object.entries(p.props)) {
      if (pp.pos) push(prop + '.position', ...pp.pos);
      if (pp.world) {
        // 道具的世界方向 = 根 × 身體 ×（手）× 道具，反推道具自己要轉多少
        qTmp.copy(qRoot).multiply(qBody);
        if (pp.on === 'leg0' || pp.on === 'leg1') qTmp.multiply(quatOf(p.legs[pp.on === 'leg0' ? 0 : 1], qLeg));
        qTmp.invert().multiply(quatOf(pp.world, qLeg));
        pushQ(prop + '.quaternion', qTmp);
      } else if (pp.rot) {
        pushQ(prop + '.quaternion', quatOf(pp.rot, qTmp));
      }
    }
  }
  const tracks: THREE.KeyframeTrack[] = [];
  for (const [key, values] of Object.entries(ch)) {
    // 道具要每一格都有寫才算數
    const size = key.endsWith('.quaternion') ? 4 : 3;
    if (values.length !== n * size) continue;
    tracks.push(size === 4 ? new THREE.QuaternionKeyframeTrack(key, times, values) : new THREE.VectorKeyframeTrack(key, times, values));
  }
  return new THREE.AnimationClip(name, duration, tracks);
}

// ── 立起來 ──────────────────────────────────────────────

const HIP = RIG.hip;
const hipV = new THREE.Vector3();

/**
 * 以後腳的髖關節為軸轉動身體。pitch 是 Body 的 x 旋轉（-80 左右就是像人一樣站著），
 * hipY 是髖關節離地多高（0.3 是站著，0.2 左右是坐在地上），at 是髖關節的前後左右位移。
 */
function tilt(pitch: number, hipY = HIP.y, at: [number, number] = [0, 0], yaw = 0, roll = 0): { bodyPos: V3; bodyRot: V3 } {
  const rot: V3 = [pitch, yaw, roll];
  hipV.copy(HIP).applyQuaternion(quatOf(rot, qTmp));
  return { bodyRot: rot, bodyPos: [at[0] - hipV.x, hipY - hipV.y, HIP.z + at[1] - hipV.z] };
}

// ── 移動 ────────────────────────────────────────────────

const STAND: Pose = {};

/** 開心地小跑步回去做自己的事。循環 0.7 秒。 */
const WALK_LEN = 0.7;
function walkPose(t: number): Pose {
  const s = sin(t / WALK_LEN);
  const bob = Math.abs(s);
  return {
    bodyPos: [0, 0.035 * bob, 0],
    bodyRot: [0, 0, 3 * s],
    headRot: [4 * bob - 4, 0, -4 * s],
    legs: [
      [42 * s, 0, 0],
      [-42 * s, 0, 0],
      [-42 * s, 0, 0],
      [42 * s, 0, 0],
    ],
    tailRot: [8, 30 * sin((t / WALK_LEN) * 2), 0],
    earOut: [6 + 10 * bob, 6 + 10 * bob],
    earBack: 8 * bob,
    tongue: 0.45,
  };
}

/** 嚇到狂奔：前後腳一開一合、耳朵往後飛、眼睛瞪大、舌頭甩出來。循環 0.34 秒。 */
const RUN_LEN = 0.34;
function runPose(t: number): Pose {
  const u = t / RUN_LEN;
  const s = sin(u);
  const c = cos(u);
  return {
    bodyPos: [0, 0.07 + 0.07 * sin(u + 0.2), 0],
    bodyRot: [-5 + 10 * c, 0, 0],
    headRot: [-16 - 6 * c, 0, 0],
    legs: [
      [-18 + 64 * s, 0, -5],
      [-18 + 64 * sin(u + 0.08), 0, 5],
      [12 - 64 * s, 0, -5],
      [12 - 64 * sin(u + 0.08), 0, 5],
    ],
    tailRot: [35 + 10 * s, 0, 0],
    earOut: [22, 22],
    earBack: 58 + 14 * s,
    eyes: 1.3,
    tongue: 0.9,
  };
}

/** 裝昏迷的狗偷溜：像小偷一樣踮著腳尖、兩隻前腳縮在胸前、東張西望。循環 0.72 秒。 */
const CREEP_LEN = 0.72;
function creepPose(t: number): Pose {
  const pitch = -66;
  const step = sin(t / 0.36);
  return {
    ...tilt(pitch, 0.3 + 0.03 * Math.abs(step), [0, 0.1], 0, 4 * step),
    headRot: [-pitch - 4, 38 * sin(t / CREEP_LEN), 0],
    legs: [
      [-pitch - 96 + 8 * step, 0, 14],
      [-pitch - 96 - 8 * step, 0, -14],
      [-pitch + 36 * step, 0, 0],
      [-pitch - 36 * step, 0, 0],
    ],
    tailRot: [-55, 0, 0],
    earOut: [10, 10],
    eyes: 1.2,
  };
}

/** 喘氣：站著、頭低低、舌頭伸出來、身體快速起伏。循環 0.5 秒。 */
const PANT_LEN = 0.5;
function pantPose(t: number): Pose {
  const huff = sin(t / 0.25);
  return {
    bodyPos: [0, -0.03 + 0.016 * huff, 0],
    bodyRot: [6, 0, 0],
    headRot: [14 + 5 * huff, 0, 0],
    legs: [
      [0, 0, -9],
      [0, 0, 9],
      [0, 0, -7],
      [0, 0, 7],
    ],
    tailRot: [-28, 0, 0],
    earOut: [4 + 4 * huff, 4 + 4 * huff],
    eyes: 0.5,
    tongue: 0.8 + 0.2 * huff,
  };
}

/** 緊張：被嚇跑後安定下來，壓低身體、夾著尾巴發抖，頭左右張望。循環 3 秒。 */
const NERVOUS_LEN = 3;
function nervousPose(t: number): Pose {
  const scan = Math.tanh(2.5 * sin(t / NERVOUS_LEN)) / Math.tanh(2.5);
  const shiver = sin(t * 11);
  return {
    bodyPos: [0, -0.05, 0],
    bodyRot: [6, 0, 1.8 * shiver],
    headRot: [4, 42 * scan, 0],
    legs: [
      [9, 0, -6],
      [9, 0, 6],
      [-9, 0, -5],
      [-9, 0, 5],
    ],
    tailRot: [-58, 3 * shiver, 0],
    earOut: [3, 3],
    earBack: 14,
    eyes: 1.15,
  };
}

// ── 活動 ────────────────────────────────────────────────

/**
 * 煮菜：像人一樣站著，一手拿平底鍋、一手拿鍋鏟翻炒，每隔幾秒把鬆餅拋起來接住，
 * 頭跟著鬆餅抬起來。循環 3 秒。
 */
const COOK_LEN = 3;
function cookPose(t: number): Pose {
  const pitch = -80;
  const stir = t * 2;
  const dip = windowed(t, 1.5, 1.78, 0.12);
  const flick = windowed(t, 1.76, 2.1, 0.1);
  const air = clamp01((t - 1.82) / 0.78);
  const fly = Math.sin(Math.PI * air);
  const lick = windowed(t, 2.62, 2.95, 0.1);
  const calm = 1 - Math.max(dip, flick, fly);
  return {
    ...tilt(pitch, 0.3 + 0.03 * flick - 0.02 * dip, [0, 0.12], 0, 2.5 * sin(t / COOK_LEN)),
    headRot: [-pitch + 16 - 44 * fly + 6 * lick, -10 * calm, 0],
    legs: [
      // 拿鍋鏟的手：在鍋子上面畫圈
      [-pitch - 58 + 9 * sin(stir) * calm - 20 * fly, 0, 16 + 10 * cos(stir) * calm],
      // 拿鍋子的手：先沉一下再往上甩
      [-pitch - 60 + 12 * dip - 30 * flick, 0, -4],
      [-pitch, 0, -5],
      [-pitch, 0, 5],
    ],
    tailRot: [10, 26 * sin(t * 2), 0],
    earOut: [6 + 18 * fly, 6 + 18 * fly],
    eyes: 1 + 0.3 * fly,
    tongue: 0.75 * lick,
    props: {
      Pan: { world: [-14 * flick + 6 * dip, 0, 0], on: 'leg1' },
      Pancake: { pos: [0, 0.045 + 0.62 * fly, 0.19], rot: [360 * ease(air), 0, 0] },
      Spatula: { rot: [-32, 0, 0] },
    },
  };
}

/** 看書：坐著、兩手捧書、戴眼鏡，頭一行一行掃過去，看完一頁用手翻頁。循環 4.5 秒。 */
const READ_LEN = 4.5;
function readPose(t: number): Pose {
  const pitch = -72;
  const flip = windowed(t, 3.75, 4.2, 0.14);
  // 一行一行看：慢慢往右掃，再快速跳回左邊
  const line = ((t / 1.25) % 1) * (1 - flip);
  const scan = (line - 0.5) * 2;
  const breath = sin(t / READ_LEN);
  return {
    ...tilt(pitch, 0.19 + 0.006 * breath, [0, 0.02]),
    headRot: [-pitch + 26 - 4 * flip, 11 * scan, 3 * scan],
    legs: [
      [-pitch - 50 - 14 * flip, 0, 13 - 22 * flip],
      [-pitch - 50, 0, -13],
      [-pitch - 88 + 5 * sin(t / 1.5), 0, -15],
      [-pitch - 88 - 5 * sin(t / 1.5), 0, 15],
    ],
    tailRot: [-20, 16 * sin(t / 2.25), 0],
    eyes: 0.9,
    props: {
      Book: { pos: [0, -0.02, 0.26], world: [50 + 5 * flip, 180, 0], on: 'body' },
    },
  };
}

/** 聽音樂：戴著耳機站著跳舞，屁股左右扭、兩手輪流指向天空、閉著眼睛陶醉。循環 2 秒。 */
const MUSIC_LEN = 2;
function musicPose(t: number): Pose {
  const pitch = -80;
  const beat = Math.abs(sin(t));
  const sway = sin(t / MUSIC_LEN);
  const open = windowed(t, 1.5, 1.95, 0.1);
  return {
    ...tilt(pitch, 0.3 - 0.045 * beat, [0.07 * sway, 0.12], 14 * sway, 9 * sway),
    headRot: [-pitch + 4 + 7 * beat, -8 * sway, -15 * sway],
    legs: [
      [-pitch - 95 - 60 * sway, 0, -22],
      [-pitch - 95 + 60 * sway, 0, 22],
      [-pitch, 0, -8 - 16 * beat],
      [-pitch, 0, 8 + 16 * beat],
    ],
    tailRot: [10, 38 * sin(t * 2), 0],
    earOut: [8 + 16 * beat, 8 + 16 * beat],
    eyes: 0.05 + 0.95 * open,
    tongue: 0.35,
  };
}

/**
 * 玩玩具：前腳趴下、屁股翹高搖尾巴，接著整隻撲到半空中，落地後興奮地原地轉一圈。循環 3.6 秒。
 */
const TOY_LEN = 3.6;
function toyPose(t: number): Pose {
  const wiggle = sin(t * 5);
  const bow: Pose = {
    bodyPos: [0, -0.075, 0.03],
    bodyRot: [22, 5 * wiggle, 6 * wiggle],
    headRot: [-40, 0, 8 * sin(t * 2.5)],
    legs: [
      [-100, 0, -10],
      [-100, 0, 10],
      [-22, 0, -6],
      [-22, 0, 6],
    ],
    tailRot: [14, 46 * sin(t * 6), 0],
    earOut: [10, 10],
    tongue: 1,
  };
  const air = clamp01((t - 1.3) / 0.75);
  const leap: Pose = {
    bodyPos: [0, 0.12 + 0.62 * Math.sin(Math.PI * air), 0],
    bodyRot: [-30 + 52 * air, 0, 0],
    headRot: [-14, 0, 0],
    legs: [
      [-72, 0, -16],
      [-72, 0, 16],
      [66, 0, -14],
      [66, 0, 14],
    ],
    tailRot: [30, 0, 0],
    earOut: [55, 55],
    earBack: 30,
    eyes: 1.25,
    tongue: 1,
  };
  const turn = ramp(t, 2.15, 3.2);
  const gallop = sin(t / 0.3);
  const spin: Pose = {
    rootRot: [0, 360 * turn, 0],
    bodyPos: [0, 0.05 + 0.05 * Math.abs(gallop), 0],
    bodyRot: [-4, 0, -12],
    headRot: [-10, 20, 0],
    legs: [
      [50 * gallop, 0, 0],
      [-50 * gallop, 0, 0],
      [-50 * gallop, 0, 0],
      [50 * gallop, 0, 0],
    ],
    tailRot: [20, 40 * sin(t * 5), 0],
    earOut: [30, 30],
    earBack: 20,
    tongue: 1,
  };
  const wLeap = windowed(t, 1.26, 2.08, 0.1);
  const wSpin = windowed(t, 2.1, 3.3, 0.14);
  return mixPose(mixPose(bow, leap, wLeap), spin, wSpin);
}

/** 曬太陽：躺在躺椅上，翹著腳抖啊抖，兩手放在肚子上偶爾拍一拍，慢慢左右看。循環 6 秒。 */
const SUN_LEN = 6;
function sunPose(t: number): Pose {
  const pitch = -42;
  const breath = sin(t / 3);
  const bob = sin(t * 1.5);
  const pat = windowed(t, 3.4, 4.6, 0.2) * Math.abs(sin(t * 2.5));
  return {
    ...tilt(pitch, 0.17 + 0.008 * breath, [0, -0.62]),
    headRot: [-pitch - 24 + 1.5 * breath, 16 * sin(t / SUN_LEN), 0],
    legs: [
      [-pitch - 40 - 14 * pat, 0, 26],
      [-pitch - 40, 0, -26],
      [-pitch - 84, 0, -8],
      // 翹起來的那隻腳
      [-pitch - 108 + 8 * bob, 0, -26],
    ],
    tailRot: [-10, 16 * sin(t / 3), 0],
    earOut: [14, 14],
  };
}

/** 窗簾後面躲著的位置（相對活動點）。窗簾在 z = 0.66，右邊緣在 x = -0.12。 */
const HIDE: V3 = [-0.56, 0, 0.36];
/**
 * 躲貓貓：站在窗簾後面，從邊緣探出半個身體、吐舌頭搖尾巴，過一下又縮回去。循環 3.6 秒。
 */
const PEEK_LEN = 3.6;
function peekPose(t: number): Pose {
  const pitch = -82;
  const out = windowed(t, 0.45, 2.9, 0.22);
  const wave = sin(t * 2.5) * out;
  return {
    rootPos: [HIDE[0] + 0.3 * out, 0, HIDE[2]],
    ...tilt(pitch, 0.3, [0, 0.12], -8 * out, -24 * out),
    headRot: [-pitch + 4, 6 * out, -13 * out + 4 * wave],
    legs: [
      [-pitch - 20, 0, -6],
      // 扶著窗簾邊的那隻手
      [-pitch - 20 - 92 * out + 8 * wave, 0, 10 * out],
      [-pitch, 0, -4],
      [-pitch, 0, 4],
    ],
    tailRot: [10, 34 * sin(t * 4) * out, 0],
    earOut: [8 + 10 * out, 8],
    eyes: 1 + 0.2 * out,
    tongue: out,
  };
}

/** 睡覺：趴著、四肢攤開、下巴貼地、閉眼。偶爾夢到在跑步，腳會划幾下。循環 6 秒。 */
const SLEEP_LEN = 6;
function sleepPose(t: number): Pose {
  const breath = sin(t / 3);
  const dream = windowed(t, 4.1, 5.5, 0.25);
  const paddle = sin(t * 5.5) * 18 * dream;
  const twitch = windowed(t, 1.6, 2.0, 0.08);
  return {
    bodyPos: [0, -0.165 + 0.012 * breath, 0],
    bodyRot: [0, 0, 4 + 1.2 * breath],
    headPos: [0.03, -0.235 + 0.008 * breath, 0.1],
    headRot: [8, 0, 14 + 3 * twitch],
    legs: [
      [-82 + paddle, 0, -16],
      [-82 - paddle, 0, 16],
      [80 - paddle, 0, 14],
      [80 + paddle, 0, -14],
    ],
    tailRot: [-30, 22 * twitch * sin(t * 4) + 12 * dream * sin(t * 6), 0],
    earOut: [18, 30],
    eyes: 0,
    tongue: 0.3 * dream,
  };
}

/** 上廁所：像人一樣坐在馬桶上看報紙，用力時發抖瞇眼，解放後搖尾巴吐舌頭。循環 4.8 秒。 */
const TOILET_LEN = 4.8;
function toiletPose(t: number): Pose {
  const pitch = -74;
  const strain = windowed(t, 0.5, 2.6, 0.35);
  const relief = windowed(t, 2.8, 4.4, 0.3);
  const shiver = sin(t * 13) * strain;
  const read = sin(t / TOILET_LEN);
  const kick = sin(t * 1.25) * 14 * (1 - strain);
  return {
    ...tilt(pitch + 5 * strain - 3 * relief, 0.2 + 0.012 * shiver - 0.015 * relief, [0, 0.12], 0, 1.8 * shiver),
    headRot: [-pitch + 24 + 10 * strain - 20 * relief, 12 * read * (1 - strain), 4 * shiver],
    legs: [
      [-pitch - 52 + 2 * shiver, 0, 10],
      [-pitch - 52 - 2 * shiver, 0, -10],
      [-pitch - 62 + kick - 8 * strain, 0, -10],
      [-pitch - 62 - kick - 8 * strain, 0, 10],
    ],
    tailRot: [-12 * strain, 32 * relief * sin(t * 4), 0],
    earOut: [4 + 6 * strain, 4 + 6 * strain],
    eyes: 1 - 0.9 * strain,
    tongue: 0.9 * relief,
    props: {
      Newspaper: { pos: [0, 0.02, 0.24], world: [-52, 180, 0], on: 'body' },
    },
  };
}

/** 看電視：癱坐著、後腳伸直，一手拿遙控器對著電視按，看到好笑的會仰頭大笑。循環 6 秒。 */
const TV_LEN = 6;
function tvPose(t: number): Pose {
  const pitch = -62;
  const press = windowed(t, 1.0, 1.25, 0.08) + windowed(t, 1.5, 1.75, 0.08);
  const laugh = windowed(t, 3.0, 5.2, 0.25);
  const bounce = Math.abs(sin(t * 4.5)) * laugh;
  const stare = 1 - laugh;
  return {
    ...tilt(pitch - 10 * laugh, 0.19 + 0.035 * bounce, [0, 0.02], 0, 3 * sin(t * 2.25) * laugh),
    headRot: [-pitch - 6 - 22 * laugh + 4 * bounce, 6 * sin(t / 3) * stare, 6 * sin(t * 2.25) * laugh],
    legs: [
      [-pitch - 38 - 26 * laugh * bounce, 0, 20],
      [-pitch - 88 - 12 * press, 0, -6],
      [-pitch - 88 + 12 * bounce, 0, -14],
      [-pitch - 88 + 12 * (laugh - bounce), 0, 14],
    ],
    tailRot: [-10, 34 * laugh * sin(t * 4.5), 0],
    earOut: [6 + 12 * bounce, 6 + 12 * bounce],
    eyes: 1 - 0.85 * laugh,
    tongue: laugh,
  };
}

// ── 昏迷 ────────────────────────────────────────────────

/** 倒下的樣子。真昏迷和裝昏迷用同一套，每隻狗隨機挑一種。 */
export type FallStyle = 'side' | 'back';
export const FALL_STYLES: FallStyle[] = ['side', 'back'];
/** 倒下的動畫播到這裡就不動了。 */
export const FALL_LEN = 1.5;

/** 側躺：先暈頭轉向晃兩下，再直挺挺倒向一邊、舌頭掉出來、腳抽一下。 */
function koSidePose(t: number): Pose {
  const dizzy = windowed(t, 0, 0.5, 0.12);
  const fall = ramp(t, 0.42, 0.78);
  const down = fall * fall;
  const bounce = windowed(t, 0.74, 1.0, 0.1);
  const twitch = windowed(t, 1.05, 1.4, 0.08) * sin(t * 7);
  const roll = -86 * down + 14 * sin(t * 2.6) * dizzy * (1 - fall) - 5 * bounce;
  return {
    bodyPos: [-0.36 * down, 0.235 * down + 0.05 * bounce + 0.04 * dizzy * (1 - fall), 0],
    bodyRot: [0, 0, roll],
    headPos: [0, 0, 0],
    headRot: [8 * down + 14 * cos(t * 2.6) * dizzy * (1 - fall), -26 * down, 10 * down + 16 * sin(t * 2.6) * dizzy * (1 - fall)],
    legs: [
      [-30 * down, 0, 32 * down + 10 * twitch],
      [-14 * down, 0, 5 * down],
      [28 * down + 12 * twitch, 0, 32 * down],
      [14 * down, 0, 5 * down],
    ],
    tailRot: [-34 * down, 0, 0],
    earOut: [30 * down, 6 * down],
    // 眼睛換成 ✕（art_preview.ts）；偷看時睜開的那隻要瞪大
    eyes: 1.25,
    tongue: 0.4 + 0.6 * fall,
  };
}

/** 四腳朝天：原地跳起來翻半圈，背著地、四隻腳直直指向天空還會抖。 */
function koBackPose(t: number): Pose {
  const hop = windowed(t, 0.05, 0.62, 0.2);
  const flip = ramp(t, 0.12, 0.6);
  const land = windowed(t, 0.58, 0.9, 0.1);
  // 落地後四隻腳「咚」地晃幾下才停
  const boing = Math.exp(-Math.max(0, t - 0.6) * 5) * sin((t - 0.6) * 5.5) * ramp(t, 0.55, 0.65);
  return {
    bodyPos: [0, 0.64 * flip + 0.32 * hop + 0.04 * land, 0],
    bodyRot: [0, 0, -180 * flip],
    headPos: [0, -0.17 * flip, 0.05 * flip],
    headRot: [76 * flip, 0, 14 * flip],
    legs: [
      [-12 * flip + 16 * boing, 0, -10 * flip],
      [-12 * flip - 16 * boing, 0, 10 * flip],
      [12 * flip - 16 * boing, 0, -10 * flip],
      [12 * flip + 16 * boing, 0, 10 * flip],
    ],
    tailRot: [-20 * flip, 0, 0],
    earOut: [72 * flip, 72 * flip],
    // 眼睛換成 ✕（art_preview.ts）；偷看時睜開的那隻要瞪大
    eyes: 1.25,
    tongue: 0.4 + 0.6 * flip,
  };
}

const FALL_POSE: Record<FallStyle, (t: number) => Pose> = { side: koSidePose, back: koBackPose };

/** 裝昏迷的狗偷看一次要多久。 */
export const LOOK_LEN = 2.4;
/** 偷看：抬起頭、左右瞄一下再躺回去。疊加在倒下的姿勢上。 */
function lookPose(style: FallStyle, t: number): Pose {
  const up = windowed(t, 0, LOOK_LEN, 0.3);
  const scan = sin(t / 1.2) * up;
  if (style === 'side') return { headRot: [0, -16 * up + 10 * scan, 24 * up], headPos: [0, 0, 0] };
  return { headRot: [-34 * up, 16 * scan, 0], headPos: [0, 0.03 * up, 0] };
}

/** 裝昏迷的狗爬起來要多久（這段時間還留在原地）。 */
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
      return { tailRot: [0, 40 * sin(t * 6) * k, 0], bodyRot: [0, 0, 3.5 * sin(t * 6) * k] };
    }
    case 'sneeze': {
      // 仰頭蓄力，再猛地往前一噴
      const wind = ease(t / 0.55) * (1 - ease((t - 0.55) / 0.07));
      const snap = ease((t - 0.55) / 0.07) * (1 - ease((t - 0.7) / 0.4));
      return { headRot: [-24 * wind + 30 * snap, 0, 0], bodyPos: [0, 0.05 * snap, 0], eyes: 1 - snap, earOut: [40 * snap, 40 * snap] };
    }
  }
}
const FIDGET_LEN: Record<FidgetKind, number> = { look: 1.8, wag: 1.4, sneeze: 1.15 };
const FIDGET_TRACKS: Record<FidgetKind, RegExp> = {
  look: /^Head\.quaternion$/,
  wag: /^(Tail|Body)\.quaternion$/,
  sneeze: /^(Head\.quaternion|Body\.position|Eye[LR]\.scale|Ear[LR]\.quaternion)$/,
};

// ── 組裝 ────────────────────────────────────────────────

/** 從站姿進入活動：一邊過渡到活動姿勢，一邊小跳一下。 */
function enterClip(name: string, dur: number, target: Pose, hop = 0.1) {
  return bake(name, dur, (t) => {
    const u = t / dur;
    const p = fullPose(mixPose(STAND, target, ease(u)));
    p.bodyPos = [p.bodyPos[0], p.bodyPos[1] + hop * Math.sin(Math.PI * u), p.bodyPos[2]];
    return p;
  });
}

/** 被嚇到跳起來：從活動姿勢彈回站姿，四腳亂揮、耳朵飛起來、眼睛瞪大。 */
function exitClip(name: string, dur: number, from: Pose, hop = 0.26) {
  return bake(name, dur, (t) => {
    const u = t / dur;
    const p = fullPose(mixPose(from, STAND, ease(u * 1.5)));
    const air = Math.sin(Math.PI * clamp01(u));
    const flail = sin(t * 9) * 30 * air;
    p.bodyPos = [p.bodyPos[0], p.bodyPos[1] + hop * air, p.bodyPos[2]];
    p.legs = [
      [p.legs[0][0] + flail, p.legs[0][1], p.legs[0][2]],
      [p.legs[1][0] - flail, p.legs[1][1], p.legs[1][2]],
      [p.legs[2][0] - flail, p.legs[2][1], p.legs[2][2]],
      [p.legs[3][0] + flail, p.legs[3][1], p.legs[3][2]],
    ];
    p.eyes = 1.3;
    p.tongue = 0;
    p.earOut = [p.earOut[0] + 50 * air, p.earOut[1] + 50 * air];
    p.headRot = [p.headRot[0] - 14 * air, p.headRot[1], p.headRot[2]];
    p.props = {};
    return p;
  });
}

interface ActivityDef {
  len: number;
  pose: (t: number) => Pose;
  enter: number;
  exit: number;
  /** 進入時小跳多高。 */
  hop?: number;
}

/** 活動名稱 → 循環動作。clip 的名稱就是活動名稱，另外有 _enter 和 _exit。 */
const ACTIVITIES: Record<string, ActivityDef> = {
  cook: { len: COOK_LEN, pose: cookPose, enter: 0.8, exit: 0.6 },
  read: { len: READ_LEN, pose: readPose, enter: 0.8, exit: 0.6 },
  music: { len: MUSIC_LEN, pose: musicPose, enter: 0.7, exit: 0.6 },
  toy: { len: TOY_LEN, pose: toyPose, enter: 0.6, exit: 0.55 },
  sun: { len: SUN_LEN, pose: sunPose, enter: 0.9, exit: 0.7, hop: 0.16 },
  peek: { len: PEEK_LEN, pose: peekPose, enter: 0.8, exit: 0.7 },
  sleep: { len: SLEEP_LEN, pose: sleepPose, enter: 0.9, exit: 0.6, hop: 0.06 },
  toilet: { len: TOILET_LEN, pose: toiletPose, enter: 0.8, exit: 0.6, hop: 0.12 },
  tv: { len: TV_LEN, pose: tvPose, enter: 0.8, exit: 0.6 },
};
export const ACTIVITY_NAMES = Object.keys(ACTIVITIES);

/** 每隻狗都會用到的動作。 */
export const COMMON_CLIPS = ['walk', 'run', 'creep', 'pant', 'nervous', 'ko_side', 'ko_back', 'look_side', 'look_back'];

/** 某個活動會用到的三個動作名稱。 */
export function activityClips(activity: string) {
  return ACTIVITIES[activity] ? [activity + '_enter', activity, activity + '_exit'] : [];
}

/** 產生所有動作：名稱 → clip。 */
export function buildClips() {
  const clips = new Map<string, THREE.AnimationClip>();
  const add = (c: THREE.AnimationClip) => clips.set(c.name, c);

  add(bake('walk', WALK_LEN, walkPose));
  add(bake('run', RUN_LEN, runPose));
  add(bake('creep', CREEP_LEN, creepPose));
  add(bake('pant', PANT_LEN, pantPose));
  add(bake('nervous', NERVOUS_LEN, nervousPose));

  for (const [name, def] of Object.entries(ACTIVITIES)) {
    add(enterClip(name + '_enter', def.enter, def.pose(0), def.hop));
    add(bake(name, def.len, def.pose));
    add(exitClip(name + '_exit', def.exit, def.pose(0)));
  }

  for (const style of FALL_STYLES) {
    add(bake('ko_' + style, FALL_LEN, FALL_POSE[style]));
    // 偷看只動頭，疊加在躺著的姿勢上
    const look = bake('look_' + style, LOOK_LEN, (t) => lookPose(style, t));
    look.tracks = look.tracks.filter((tr) => /^Head\./.test(tr.name));
    THREE.AnimationUtils.makeClipAdditive(look);
    add(look);
  }
  return clips;
}

/** 疊加用的小動作 clip。 */
export function buildFidgetClips() {
  const clips = new Map<FidgetKind, THREE.AnimationClip>();
  for (const kind of FIDGET_KINDS) {
    const clip = bake('fidget_' + kind, FIDGET_LEN[kind], (t) => fidgetPose(kind, t));
    // 只留下這個小動作真的會動到的節點，其他節點不要被疊加影響
    clip.tracks = clip.tracks.filter((tr) => FIDGET_TRACKS[kind].test(tr.name));
    THREE.AnimationUtils.makeClipAdditive(clip);
    clips.set(kind, clip);
  }
  return clips;
}
