import * as THREE from 'three';

/**
 * 狗的模型，用程式產生。
 *
 * 低面數、一片一片切面的紙模型風格：大頭、大眼睛（有反光）、白色吻部、垂耳、短腿。
 * 沒有骨架，是一層一層的節點；動畫（dog_clips.ts）直接對節點名稱寫 track：
 *
 *   artDog › Dog › Body › Head › EarL / EarR / EyeL / EyeR / EyeXL / EyeXR / Tongue / Glasses
 *                       › Leg0–3（0、1 前腳；2、3 後腳）
 *                       › Tail
 *
 * 模型面向 +z。同一個節點底下的東西（身體＋圍裙、頭＋頭巾…）合併成一個網格，
 * 顏色寫在頂點上，全部共用一個材質，一隻狗大約 15 個 draw call。
 */

type V3 = [number, number, number];

// ── 站姿下的尺寸 ─────────────────────────────────────────

/** 整隻狗的縮放。模型是照 1.0 做的，放進場景時縮一點。 */
export const DOG_SCALE = 0.88;

/** 動畫需要知道的站姿數值。 */
export const RIG = {
  /** Head 的軸心在脖子根部，這樣站著、坐著、趴著時頭都在身體的正上方。 */
  headPos: new THREE.Vector3(0, 0.54, 0.28),
  /** 頭的中心相對 Head 軸心的位置。 */
  skullCenter: new THREE.Vector3(0, 0.16, 0.06),
  eyeScale: new THREE.Vector3(0.054, 0.07, 0.03),
  /** 舌頭收在嘴裡時的位置和大小。 */
  tongueIn: { pos: new THREE.Vector3(0, 0.02, 0.33), scale: 0.2 },
  /** 舌頭整個伸出來時。 */
  tongueOut: { pos: new THREE.Vector3(0, -0.012, 0.415), scale: 1 },
  /** 後腳的髖關節。立起來、坐下時身體以這裡為軸。 */
  hip: new THREE.Vector3(0, 0.3, -0.24),
  legPos: [
    new THREE.Vector3(-0.155, 0.32, 0.2),
    new THREE.Vector3(0.155, 0.32, 0.2),
    new THREE.Vector3(-0.15, 0.3, -0.24),
    new THREE.Vector3(0.15, 0.3, -0.24),
  ],
  /** 腳掌相對腳的軸心。道具拿在這裡。 */
  paw: new THREE.Vector3(0, -0.25, 0.03),
  tailPos: new THREE.Vector3(0, 0.47, -0.33),
  earPos: new THREE.Vector3(0.25, 0.36, 0.03),
  earPosPointy: new THREE.Vector3(0.2, 0.37, 0),
  eyePos: new THREE.Vector3(0.128, 0.175, 0.3),
};

const TORSO = { c: new THREE.Vector3(0, 0.4, -0.03), r: new THREE.Vector3(0.24, 0.23, 0.34) };
const SKULL = { c: RIG.skullCenter, r: new THREE.Vector3(0.33, 0.29, 0.3) };

// ── 毛色與裝扮 ───────────────────────────────────────────

export type CoatName = 'cream' | 'corgi' | 'choco';
export type Outfit = 'cook' | 'read' | 'music' | 'rich' | 'zoom' | 'sleep' | 'collar';

interface Coat {
  fur: string;
  /** 吻部、肚子。 */
  light: string;
  paw: string;
  ear: string;
  earIn: string;
  brow: string;
  tailTip: string;
  /** 額頭到鼻子中間有一道白。 */
  blaze: boolean;
  /** 臉頰下半是白的。 */
  cheeks: boolean;
  ears: 'floppy' | 'pointy';
}

const COATS: Record<CoatName, Coat> = {
  // 概念圖的主角：奶油色、咖啡色垂耳
  cream: {
    fur: '#f0e0c0',
    light: '#fff8e8',
    paw: '#f9eed6',
    ear: '#6f4a35',
    earIn: '#6f4a35',
    brow: '#80573f',
    tailTip: '#f0e0c0',
    blaze: false,
    cheeks: false,
    ears: 'floppy',
  },
  // 柯基：橘色、尖耳、白臉白肚
  corgi: {
    fur: '#e19a4c',
    light: '#fff6e4',
    paw: '#fff6e4',
    ear: '#c97f38',
    earIn: '#f2a9a2',
    brow: '#b8702f',
    tailTip: '#fff6e4',
    blaze: true,
    cheeks: true,
    ears: 'pointy',
  },
  // 巧克力色、深色垂耳、淺色吻部
  choco: {
    fur: '#9a6a48',
    light: '#f1dcba',
    paw: '#f1dcba',
    ear: '#5a3a28',
    earIn: '#5a3a28',
    brow: '#f1dcba',
    tailTip: '#f1dcba',
    blaze: false,
    cheeks: false,
    ears: 'floppy',
  },
};

const INK = '#2c2422';
const PINK = '#ef8fa0';
const MOUTH = '#7a2f3a';
const COLLAR_COLORS = ['#e2574c', '#3f8fd0', '#39a98b', '#a569c9'];

export interface DogLook {
  coat: CoatName;
  outfit: Outfit;
  /** 項圈顏色（只有 collar 裝扮用得到）。 */
  collar: number;
}

/** 每種活動的專屬裝扮。其他的戴項圈。 */
const ACTIVITY_OUTFIT: Record<string, Outfit> = {
  cook: 'cook',
  read: 'read',
  music: 'music',
  sun: 'rich',
  toy: 'zoom',
  sleep: 'sleep',
};

/** 毛色照出場順序輪：一半是奶油色，其他是柯基和巧克力色，場上比較好認誰是誰。 */
const COAT_ORDER: CoatName[] = ['cream', 'corgi', 'cream', 'choco'];

export function lookFor(activity: string, index: number): DogLook {
  return {
    coat: COAT_ORDER[index % COAT_ORDER.length],
    outfit: ACTIVITY_OUTFIT[activity] ?? 'collar',
    collar: index % COLLAR_COLORS.length,
  };
}

// ── 幾何工具 ─────────────────────────────────────────────

type Paint = string | ((centroid: THREE.Vector3, normal: THREE.Vector3) => string | null);

const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const vc = new THREE.Vector3();
const vn = new THREE.Vector3();
const vcen = new THREE.Vector3();
const tmpColor = new THREE.Color();

/** 把很多小零件收集成一個網格。每個三角形自己一個法線和顏色，看起來就是一片一片的切面。 */
class Builder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private seed: number;

  constructor(seed = 1) {
    this.seed = seed * 9301 + 49297;
  }

  private rand() {
    this.seed = (this.seed * 1664525 + 1013904223) % 4294967296;
    return this.seed / 4294967296;
  }

  /**
   * 加入一個零件。paint 可以是顏色，也可以依每一面的位置和法線決定顏色（回傳 null 就不要這一面）。
   * jitter：每一面的明暗隨機差一點，做出紙模型的感覺。
   */
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4 | null, paint: Paint, jitter = 0.05) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position;
    const flip = m ? m.determinant() < 0 : false;
    for (let i = 0; i + 2 < p.count; i += 3) {
      va.fromBufferAttribute(p, i);
      vb.fromBufferAttribute(p, flip ? i + 2 : i + 1);
      vc.fromBufferAttribute(p, flip ? i + 1 : i + 2);
      if (m) {
        va.applyMatrix4(m);
        vb.applyMatrix4(m);
        vc.applyMatrix4(m);
      }
      vn.subVectors(vb, va).cross(vcen.subVectors(vc, va));
      if (vn.lengthSq() < 1e-14) continue;
      vn.normalize();
      vcen.copy(va).add(vb).add(vc).multiplyScalar(1 / 3);
      const c = typeof paint === 'function' ? paint(vcen, vn) : paint;
      if (!c) continue;
      tmpColor.set(c);
      const k = 1 + jitter * (this.rand() * 2 - 1);
      tmpColor.multiplyScalar(k);
      for (const v of [va, vb, vc]) {
        this.pos.push(v.x, v.y, v.z);
        this.nor.push(vn.x, vn.y, vn.z);
        this.col.push(tmpColor.r, tmpColor.g, tmpColor.b);
      }
    }
    if (g !== geo) g.dispose();
    return this;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const deg = THREE.MathUtils.degToRad;

function mat(pos: V3 = [0, 0, 0], rotDeg: V3 = [0, 0, 0], scale: V3 | number = 1) {
  const s = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(rotDeg[0]), deg(rotDeg[1]), deg(rotDeg[2]), 'XYZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(...pos), q, s);
}

/** 低面數的球，每個頂點再丟給 shape 去捏形狀（p 進來時是單位球上的點）。 */
function blob(detail: number, shape?: (p: THREE.Vector3) => void) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  if (shape) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      va.fromBufferAttribute(p, i).normalize();
      shape(va);
      p.setXYZ(i, va.x, va.y, va.z);
    }
  }
  return g;
}

/** 有厚度的三角形布片。 */
function flap(a: V3, b: V3, c: V3, thick = 0.02) {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const C = new THREE.Vector3(...c);
  const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A)).normalize().multiplyScalar(thick);
  const A2 = A.clone().sub(n);
  const B2 = B.clone().sub(n);
  const C2 = C.clone().sub(n);
  const tris = [A, B, C, C2, B2, A2, A, A2, B2, A, B2, B, B, B2, C2, B, C2, C, C, C2, A2, C, A2, A];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flatMap((v) => [v.x, v.y, v.z]), 3));
  return g;
}

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const box = (b: Builder, size: V3, pos: V3, rot: V3, color: string, jitter = 0.04) => b.add(UNIT_BOX, mat(pos, rot, size), color, jitter);

/** 頭的形狀：下半（臉頰）比較寬，臉稍微壓平。grow 用來做套在頭上的頭巾。 */
function skullShape(grow = 1) {
  return (p: THREE.Vector3) => {
    const wide = 1 - 0.1 * p.y;
    const front = p.z > 0 ? 0.95 : 1;
    p.set(p.x * SKULL.r.x * wide * grow, SKULL.c.y + p.y * SKULL.r.y * grow, SKULL.c.z + p.z * SKULL.r.z * front * grow);
  };
}

/** 身體的形狀：屁股圓、肩膀窄，立起來時像不倒翁。grow 用來做套在身上的圍裙。 */
function torsoShape(grow = 1) {
  return (p: THREE.Vector3) => {
    const k = (1 - 0.16 * p.z) * grow;
    p.set(p.x * TORSO.r.x * k, TORSO.c.y + p.y * TORSO.r.y * k, TORSO.c.z + p.z * TORSO.r.z * (0.5 + 0.5 * grow));
  };
}

/** 頭表面在 (x, y) 的 z（給眼睛、眉毛對位用）。 */
function skullZ(x: number, y: number) {
  const py = (y - SKULL.c.y) / SKULL.r.y;
  const px = x / (SKULL.r.x * (1 - 0.1 * py));
  return SKULL.c.z + SKULL.r.z * 0.95 * Math.sqrt(Math.max(0, 1 - px * px - py * py));
}

// ── 各個部位 ─────────────────────────────────────────────

const geoCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) geoCache.set(key, (g = make()));
  return g;
}

let sharedMaterial: THREE.MeshLambertMaterial | null = null;
/** 所有狗共用的材質（顏色在頂點上）。 */
export function dogMaterial() {
  // 場景的環境光偏綠，背光面會發灰；加一點暖色的自發光把陰影拉回來
  sharedMaterial ??= new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#2a1b10' });
  return sharedMaterial;
}

const APRON = '#f0bf2e';
const GOLD = '#e4b23a';

function bodyGeo(look: DogLook) {
  const coat = COATS[look.coat];
  const b = new Builder(11);
  b.add(blob(2, torsoShape()), null, (c, n) => (n.y < -0.3 && c.z > -0.3 ? coat.light : coat.fur));

  if (look.outfit === 'cook') {
    // 圍裙：套在肚子那一面（立起來時就是正面），加口袋和背後的蝴蝶結
    b.add(blob(2, torsoShape(1.07)), null, (c, n) => (n.y < 0.05 && c.y < 0.37 && c.z > -0.31 && c.z < 0.27 ? APRON : null), 0.06);
    box(b, [0.15, 0.02, 0.1], [0, 0.145, -0.08], [0, 0, 0], '#d9a520');
    // 繞過脖子的帶子
    b.add(new THREE.TorusGeometry(0.16, 0.02, 4, 10), mat([0, 0.43, 0.22], [-34, 0, 0]), APRON);
    b.add(blob(0), mat([-0.07, 0.635, -0.1], [0, 0, 20], [0.07, 0.03, 0.045]), APRON);
    b.add(blob(0), mat([0.07, 0.635, -0.1], [0, 0, -20], [0.07, 0.03, 0.045]), APRON);
  } else if (look.outfit === 'rich') {
    // 金鍊子，掛著一塊金牌
    b.add(new THREE.TorusGeometry(0.2, 0.022, 4, 14), mat([0, 0.42, 0.2], [-34, 0, 0]), GOLD, 0.12);
    b.add(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 6), mat([0, 0.225, 0.325], [-34, 0, 0]), GOLD, 0.12);
  } else if (look.outfit === 'zoom') {
    // 紅領巾
    const red = '#e2483d';
    b.add(new THREE.TorusGeometry(0.165, 0.035, 4, 10), mat([0, 0.43, 0.2], [-34, 0, 0]), red, 0.08);
    b.add(flap([-0.15, 0.3, 0.28], [0.15, 0.3, 0.28], [0, 0.165, 0.06], 0.02), null, red, 0.08);
  } else if (look.outfit === 'collar' || look.outfit === 'sleep' || look.outfit === 'read' || look.outfit === 'music') {
    const color = COLLAR_COLORS[look.collar % COLLAR_COLORS.length];
    b.add(new THREE.TorusGeometry(0.16, 0.024, 4, 10), mat([0, 0.43, 0.2], [-34, 0, 0]), color, 0.06);
    b.add(new THREE.CylinderGeometry(0.035, 0.035, 0.015, 6), mat([0, 0.262, 0.3], [-34, 0, 0]), GOLD, 0.1);
  }
  return b.build();
}

function headGeo(look: DogLook) {
  const coat = COATS[look.coat];
  const b = new Builder(23);
  b.add(blob(2, skullShape()), null, (c) => {
    const front = c.z > SKULL.c.z + 0.08;
    if (coat.blaze && front && Math.abs(c.x) < 0.075 && c.y > 0.1) return coat.light;
    if (coat.cheeks && front && c.y < 0.1) return coat.light;
    return coat.fur;
  });
  // 吻部
  b.add(
    blob(1, (p) => p.set(p.x * 0.155, 0.045 + p.y * 0.105, 0.3 + p.z * 0.14)),
    null,
    coat.light,
    0.035,
  );
  // 鼻子、人中、微笑
  b.add(blob(1), mat([0, 0.102, 0.428], [0, 0, 0], [0.056, 0.04, 0.04]), INK, 0.25);
  box(b, [0.012, 0.045, 0.012], [0, 0.052, 0.438], [0, 0, 0], INK, 0);
  box(b, [0.055, 0.012, 0.012], [-0.026, 0.024, 0.432], [0, -14, -24], INK, 0);
  box(b, [0.055, 0.012, 0.012], [0.026, 0.024, 0.432], [0, 14, 24], INK, 0);
  // 眉毛：內側高、外側低，看起來無辜
  for (const s of [-1, 1]) {
    const x = s * RIG.eyePos.x;
    box(b, [0.078, 0.024, 0.02], [x, 0.292, skullZ(x, 0.292) - 0.004], [-18, s * 20, s * -14], coat.brow, 0);
  }

  if (look.outfit === 'cook') {
    // 頭巾：包住頭頂和後腦勺，後面打一個結
    const scarf = '#f2c53a';
    const top = SKULL.c.y + 0.155;
    b.add(
      blob(2, skullShape(1.05)),
      null,
      (c) => {
        const back = Math.max(0, SKULL.c.z + 0.02 - c.z);
        return c.y > top - 1.25 * back ? scarf : null;
      },
      0.1,
    );
    b.add(blob(0), mat([0, 0.0, -0.25], [0, 0, 0], [0.06, 0.05, 0.05]), scarf, 0.1);
    b.add(flap([0, 0, -0.26], [-0.13, -0.11, -0.25], [-0.03, -0.13, -0.3], 0.02), null, scarf, 0.1);
    b.add(flap([0, 0, -0.26], [0.03, -0.13, -0.3], [0.13, -0.11, -0.25], 0.02), null, scarf, 0.1);
  } else if (look.outfit === 'sleep') {
    // 睡帽：歪一邊，尖端垂下來掛著毛球
    const cap = '#5b8fd6';
    b.add(new THREE.TorusGeometry(0.19, 0.04, 4, 10), mat([0.02, 0.4, 0.02], [90, 0, 8]), '#fdfdfd', 0.04);
    b.add(new THREE.ConeGeometry(0.19, 0.3, 7, 1, true), mat([0.045, 0.55, 0.02], [0, 0, -16]), cap, 0.09);
    b.add(new THREE.ConeGeometry(0.075, 0.22, 6), mat([0.2, 0.66, 0.02], [0, 0, -105]), cap, 0.09);
    b.add(blob(1), mat([0.33, 0.6, 0.02], [0, 0, 0], 0.062), '#fdfdfd', 0.04);
  } else if (look.outfit === 'music') {
    // 耳機：頭帶和兩個大耳罩
    const band = new THREE.TorusGeometry(0.365, 0.024, 4, 12, Math.PI);
    b.add(band, mat([0, SKULL.c.y, SKULL.c.z], [0, 0, 0], [1, 0.86, 1]), '#8f8894', 0.06);
    for (const s of [-1, 1]) {
      b.add(new THREE.CylinderGeometry(0.105, 0.125, 0.08, 7), mat([s * 0.365, SKULL.c.y - 0.01, SKULL.c.z], [0, 0, s * 90]), '#ee7f90', 0.07);
      b.add(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 7), mat([s * 0.41, SKULL.c.y - 0.01, SKULL.c.z], [0, 0, s * 90]), '#f7b3bd', 0.05);
    }
  }
  return b.build();
}

/** 垂耳：從頭的側上方掛下來，沿著臉頰往外張。左右對稱，這裡做的是 +x 那一邊。 */
function floppyEarGeo(coat: Coat) {
  const b = new Builder(31);
  const len = 0.4;
  b.add(
    blob(1, (p) => {
      const s = (1 - p.y) / 2; // 0 耳根、1 耳尖
      const bow = 0.15 * Math.sin(Math.PI * Math.min(1, s * 0.62)) - 0.035 * s * s;
      const width = 0.055 + 0.085 * Math.sin(Math.PI * Math.min(1, 0.12 + s * 0.8));
      p.set(bow + p.x * 0.038, 0.03 - len * s, p.z * width - 0.012 * s);
    }),
    null,
    coat.ear,
    0.09,
  );
  return b.build();
}

/** 尖耳：往上豎的三角形，前面一片粉紅色。 */
function pointyEarGeo(coat: Coat) {
  const b = new Builder(37);
  b.add(new THREE.ConeGeometry(0.115, 0.27, 4), mat([0.03, 0.1, 0], [0, 45, -16], [1, 1, 0.5]), coat.ear, 0.08);
  b.add(flap([-0.045, 0.02, 0.045], [0.1, 0.01, 0.045], [0.062, 0.2, 0.022], 0.012), null, coat.earIn, 0.05);
  return b.build();
}

/** 眼睛：單位大小的黑球加一塊白色反光。大小由節點的 scale 決定，眨眼時反光會一起壓扁。 */
function eyeGeo() {
  const b = new Builder(41);
  b.add(blob(1), null, INK, 0.2);
  b.add(blob(0), mat([0.3, 0.38, 0.78], [20, 30, 0], 0.3), '#ffffff', 0);
  b.add(blob(0), mat([-0.28, -0.3, 0.86], [0, 0, 0], 0.13), '#ffffff', 0);
  return b.build();
}

/** 昏迷時的 ✕ 眼。 */
function eyeXGeo() {
  const b = new Builder(43);
  box(b, [0.125, 0.026, 0.016], [0, 0, 0], [0, 0, 45], INK, 0);
  box(b, [0.125, 0.026, 0.016], [0, 0, 0.002], [0, 0, -45], INK, 0);
  return b.build();
}

/** 張開的嘴和舌頭。收起來時整個縮進吻部裡面。 */
function tongueGeo() {
  const b = new Builder(47);
  // 嘴巴裡面
  b.add(blob(1), mat([0, 0.012, -0.012], [0, 0, 0], [0.062, 0.03, 0.03]), MOUTH, 0.05);
  // 舌頭：從嘴裡掛下來
  b.add(
    blob(1, (p) => {
      const s = (1 - p.z) / 2; // 0 舌尖、1 舌根
      p.set(p.x * 0.045 * (1 - 0.25 * s), p.y * 0.012, p.z * 0.055);
    }),
    mat([0, -0.038, 0.018], [62, 0, 0]),
    PINK,
    0.05,
  );
  return b.build();
}

function legGeo(coat: Coat, front: boolean) {
  const b = new Builder(front ? 53 : 59);
  b.add(
    blob(1, (p) => {
      const taper = 1 + 0.1 * p.y;
      p.set(p.x * 0.084 * taper, -0.115 + p.y * 0.175, p.z * 0.09 * taper);
    }),
    null,
    coat.fur,
  );
  b.add(
    blob(1, (p) => p.set(p.x * 0.098, RIG.paw.y + Math.max(-0.75, p.y) * 0.064, RIG.paw.z + p.z * 0.118)),
    null,
    coat.paw,
    0.035,
  );
  return b.build();
}

function tailGeo(coat: Coat, stubby: boolean) {
  const b = new Builder(61);
  const len = stubby ? 0.09 : 0.16;
  b.add(
    blob(1, (p) => {
      const taper = 1 + 0.4 * p.z; // 往尾端變細（尾端是 -z）
      p.set(p.x * 0.058 * taper, p.y * 0.058 * taper, -len * 0.75 + p.z * len);
    }),
    mat([0, 0, 0], [50, 0, 0]),
    (c) => (c.y > len * 0.85 ? coat.tailTip : coat.fur),
  );
  return b.build();
}

function glassesGeo(sun: boolean) {
  const b = new Builder(67);
  const frame = sun ? '#1c1c22' : '#2f2b33';
  for (const s of [-1, 1]) {
    const x = s * RIG.eyePos.x;
    const z = skullZ(x, RIG.eyePos.y) + 0.03;
    if (sun) {
      b.add(new THREE.CylinderGeometry(0.095, 0.095, 0.024, 6), mat([x, RIG.eyePos.y + 0.004, z], [90, 0, s * -16], [1, 1, 0.74]), frame, 0.5);
    } else {
      b.add(new THREE.TorusGeometry(0.083, 0.012, 4, 10), mat([x, RIG.eyePos.y, z], [0, s * 18, 0]), frame, 0.2);
    }
    // 鏡腳
    box(b, [0.014, 0.014, 0.3], [s * 0.262, RIG.eyePos.y + 0.012, z - 0.19], [0, s * 13, 0], frame, 0.2);
  }
  box(b, [0.075, sun ? 0.024 : 0.014, 0.016], [0, RIG.eyePos.y + 0.014, skullZ(0, RIG.eyePos.y) + 0.02], [0, 0, 0], frame, 0.2);
  return b.build();
}

// ── 道具 ────────────────────────────────────────────────

function panGeo() {
  const b = new Builder(71);
  b.add(new THREE.CylinderGeometry(0.17, 0.135, 0.05, 8), mat([0, 0, 0.19]), '#3b3b43', 0.12);
  b.add(new THREE.CylinderGeometry(0.15, 0.15, 0.01, 8), mat([0, 0.024, 0.19]), '#5a5a64', 0.05);
  box(b, [0.035, 0.025, 0.17], [0, 0.005, -0.03], [0, 0, 0], '#2a2a30', 0.1);
  return b.build();
}

function pancakeGeo() {
  const b = new Builder(73);
  b.add(new THREE.CylinderGeometry(0.11, 0.11, 0.028, 7), null, (_c, n) => (Math.abs(n.y) > 0.5 ? '#e8a83e' : '#f6d98a'), 0.06);
  return b.build();
}

function spatulaGeo() {
  const b = new Builder(79);
  box(b, [0.024, 0.2, 0.024], [0, -0.1, 0], [0, 0, 0], '#8a5a3a', 0.08);
  box(b, [0.085, 0.11, 0.014], [0, -0.25, 0], [0, 0, 0], '#c9ccd4', 0.06);
  return b.build();
}

function bookGeo() {
  const b = new Builder(83);
  // 攤開的書：兩片封面夾成 V 字，裡面是書頁
  for (const s of [-1, 1]) {
    box(b, [0.23, 0.31, 0.02], [s * 0.112, 0, 0], [0, s * -16, 0], '#4f9a5d', 0.06);
    box(b, [0.21, 0.285, 0.022], [s * 0.108, 0, 0.016], [0, s * -16, 0], '#fbf4e2', 0.03);
  }
  return b.build();
}

function remoteGeo() {
  const b = new Builder(89);
  box(b, [0.065, 0.2, 0.04], [0, 0, 0], [0, 0, 0], '#3a3a44', 0.08);
  box(b, [0.032, 0.032, 0.012], [0, -0.065, 0.022], [0, 0, 0], '#ff5a4d', 0);
  box(b, [0.032, 0.05, 0.012], [0, 0.02, 0.022], [0, 0, 0], '#c9ccd4', 0);
  return b.build();
}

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
    g.arc(x, y, 9, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let paperMaterial: THREE.Material | null = null;
let bubbleMaterial: THREE.Material | null = null;

export type PropName = 'Pan' | 'Pancake' | 'Spatula' | 'Book' | 'Newspaper' | 'Remote' | 'SnoreBubble';

/** 每個道具在哪些動作出現。 */
export const PROP_CLIPS: Record<PropName, string[]> = {
  Pan: ['cook', 'cook_enter'],
  Pancake: ['cook', 'cook_enter'],
  Spatula: ['cook', 'cook_enter'],
  Book: ['read', 'read_enter'],
  Newspaper: ['toilet', 'toilet_enter'],
  Remote: ['tv', 'tv_enter'],
  SnoreBubble: ['sleep'],
};

function addProps(activity: string, rig: DogRig) {
  const m = dogMaterial();
  const put = (name: PropName, mesh: THREE.Object3D, parent: THREE.Object3D) => {
    mesh.name = name;
    mesh.visible = false;
    parent.add(mesh);
    rig.props[name] = mesh;
    return mesh;
  };
  if (activity === 'cook') {
    // 一手拿平底鍋、一手拿鍋鏟。鍋子的方向由動畫保持水平。
    const pan = put('Pan', new THREE.Mesh(cached('pan', panGeo), m), rig.legs[1]);
    pan.position.set(0, RIG.paw.y - 0.02, 0.02);
    const cake = put('Pancake', new THREE.Mesh(cached('pancake', pancakeGeo), m), pan);
    cake.position.set(0, 0.045, 0.19);
    const spatula = put('Spatula', new THREE.Mesh(cached('spatula', spatulaGeo), m), rig.legs[0]);
    spatula.position.set(0, RIG.paw.y, 0.03);
  } else if (activity === 'read') {
    put('Book', new THREE.Mesh(cached('book', bookGeo), m), rig.body);
  } else if (activity === 'toilet') {
    paperMaterial ??= new THREE.MeshLambertMaterial({ map: newspaperTexture() });
    put('Newspaper', new THREE.Mesh(cached('paper', () => new THREE.BoxGeometry(0.46, 0.012, 0.32)), paperMaterial), rig.body);
  } else if (activity === 'tv') {
    const remote = put('Remote', new THREE.Mesh(cached('remote', remoteGeo), m), rig.legs[1]);
    remote.position.set(0, RIG.paw.y - 0.07, 0.05);
  } else if (activity === 'sleep') {
    bubbleMaterial ??= new THREE.MeshLambertMaterial({ color: '#bfe9ff', transparent: true, opacity: 0.62, depthWrite: false });
    const bubble = put('SnoreBubble', new THREE.Mesh(cached('bubble', () => new THREE.IcosahedronGeometry(0.1, 1)), bubbleMaterial), rig.head);
    bubble.position.set(0.07, 0.1, 0.5);
  }
}

// ── 組裝 ────────────────────────────────────────────────

export interface DogRig {
  /** 最外層，名稱是 artDog。墊高和被喊中時的彈跳寫在這一層。 */
  root: THREE.Group;
  /** 動畫的根節點（名稱是 Dog）。躲貓貓會用它把整隻狗移到窗簾後面。 */
  dog: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  legs: THREE.Group[];
  tail: THREE.Group;
  ears: THREE.Object3D[];
  eyes: THREE.Object3D[];
  /** 昏迷時的 ✕ 眼，平常藏著。 */
  eyesX: THREE.Object3D[];
  tongue: THREE.Object3D;
  glasses: THREE.Object3D | null;
  /** 頭的正中心，表情符號和對話框對著這裡。 */
  crown: THREE.Object3D;
  /** 身體的正中心，影子跟著這裡。 */
  belly: THREE.Object3D;
  props: Partial<Record<PropName, THREE.Object3D>>;
  look: DogLook;
}

function group(name: string, parent: THREE.Object3D, pos?: THREE.Vector3) {
  const g = new THREE.Group();
  g.name = name;
  if (pos) g.position.copy(pos);
  parent.add(g);
  return g;
}

/** 做一隻狗。幾何依毛色和裝扮快取，重開一局不會重做。 */
export function buildDog(look: DogLook, activity = ''): DogRig {
  const coat = COATS[look.coat];
  const m = dogMaterial();
  const key = (part: string) => `${part}|${look.coat}`;
  const mesh = (name: string, geo: THREE.BufferGeometry, parent: THREE.Object3D) => {
    const o = new THREE.Mesh(geo, m);
    o.name = name;
    parent.add(o);
    return o;
  };

  const root = new THREE.Group();
  root.name = 'artDog';
  const dog = group('Dog', root);
  dog.scale.setScalar(DOG_SCALE);
  const body = group('Body', dog);
  mesh('BodyMesh', cached(`body|${look.coat}|${look.outfit}|${look.collar}`, () => bodyGeo(look)), body);
  const belly = group('Belly', body, TORSO.c);

  const head = group('Head', body, RIG.headPos);
  mesh('HeadMesh', cached(`head|${look.coat}|${look.outfit}`, () => headGeo(look)), head);
  const crown = group('Crown', head, RIG.skullCenter);

  const pointy = coat.ears === 'pointy';
  const earGeo = cached(key('ear'), () => (pointy ? pointyEarGeo(coat) : floppyEarGeo(coat)));
  const earAt = pointy ? RIG.earPosPointy : RIG.earPos;
  const ears: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    // 節點名稱照舊：EarL 在 -x、EarR 在 +x。左邊那隻用鏡射。
    const node = group(s < 0 ? 'EarL' : 'EarR', head, new THREE.Vector3(s * earAt.x, earAt.y, earAt.z));
    const ear = mesh('EarMesh', earGeo, node);
    ear.scale.x = s;
    ears.push(node);
  }

  const eyes: THREE.Object3D[] = [];
  const eyesX: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const x = s * RIG.eyePos.x;
    const z = skullZ(x, RIG.eyePos.y);
    const eye = mesh(s < 0 ? 'EyeL' : 'EyeR', cached('eye', eyeGeo), head);
    eye.position.set(x, RIG.eyePos.y, z - 0.012);
    eye.rotation.y = s * 0.33;
    eye.scale.copy(RIG.eyeScale);
    eyes.push(eye);
    const cross = mesh(s < 0 ? 'EyeXL' : 'EyeXR', cached('eyeX', eyeXGeo), head);
    cross.position.set(x, RIG.eyePos.y, z + 0.008);
    cross.rotation.y = s * 0.33;
    cross.visible = false;
    eyesX.push(cross);
  }

  const tongue = mesh('Tongue', cached('tongue', tongueGeo), head);
  tongue.position.copy(RIG.tongueIn.pos);
  tongue.scale.setScalar(RIG.tongueIn.scale);

  let glasses: THREE.Object3D | null = null;
  if (look.outfit === 'read' || look.outfit === 'rich') {
    const sun = look.outfit === 'rich';
    glasses = mesh('Glasses', cached(sun ? 'sunglasses' : 'glasses', () => glassesGeo(sun)), head);
  }

  const legs: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const leg = group('Leg' + i, body, RIG.legPos[i]);
    mesh('LegMesh', cached(key(i < 2 ? 'legF' : 'legB'), () => legGeo(coat, i < 2)), leg);
    legs.push(leg);
  }

  const tail = group('Tail', body, RIG.tailPos);
  mesh('TailMesh', cached(key('tail'), () => tailGeo(coat, pointy)), tail);

  const rig: DogRig = { root, dog, body, head, legs, tail, ears, eyes, eyesX, tongue, glasses, crown, belly, props: {}, look };
  addProps(activity, rig);
  return rig;
}

/** 躲貓貓用的窗簾：一排布褶掛在一根桿子上。原點是狗的活動點，狗面向 +z。 */
export function buildCurtain() {
  const curtain = new THREE.Mesh(cached('curtain', curtainGeo), dogMaterial());
  curtain.name = 'Curtain';
  return curtain;
}

function curtainGeo() {
  const b = new Builder(97);
  const cloth = '#e8c9a0';
  const left = -1.0;
  const right = -0.12;
  const pleats = 8;
  const w = (right - left) / pleats;
  for (let i = 0; i < pleats; i++) {
    const x = left + w * (i + 0.5);
    b.add(new THREE.CylinderGeometry(w * 0.62, w * 0.7, 1.42, 5), mat([x, 0.71, 0.66 + (i % 2 ? 0.02 : -0.02)], [0, i * 37, 0], [1, 1, 0.55]), cloth, 0.07);
  }
  box(b, [1.2, 0.04, 0.04], [(left + right) / 2, 1.44, 0.66], [0, 0, 0], '#6a4733', 0.05);
  return b.build();
}

/** 倒下時的臉：✕ 眼（裝昏迷偷看時，朝上的 -x 那隻睜開），眼鏡被震到額頭上。遊戲和展示頁共用。 */
export function setDownFace(rig: DogRig, down: boolean, peekEye: boolean) {
  rig.eyesX[0].visible = down && !peekEye;
  rig.eyesX[1].visible = down;
  rig.eyes[0].visible = !down || peekEye;
  rig.eyes[1].visible = !down;
  if (!rig.glasses) return;
  if (down) {
    rig.glasses.position.set(0.02, 0.1, 0);
    rig.glasses.rotation.set(-0.25, 0, 0.32);
  } else {
    rig.glasses.position.set(0, 0, 0);
    rig.glasses.rotation.set(0, 0, 0);
  }
}
