import * as THREE from 'three';
import { buildCurtain } from './dog_model';
import * as I from './scene_items';
import { C, shade } from './scene_items';
import { Kit, seeded } from './scene_kit';
import type { ActivityKind, Collider, HideSpot, Spot } from './world';

/**
 * 整個場景：一棟平房和它的院子，用程式蓋出來（不下載模型）。
 *
 * 座標：x 往東、z 往南，地圖是 30 m × 30 m（±15）。玩家從南邊的草地開始，面向北邊的房子。
 *
 *   z=-12 ┌───────┬────────────┬───────┬───────┐
 *         │ 浴室  │   主臥     │ 書房  │ 小孩房│
 *   z=-5.6├──門───┴────門──────┴─門────┴──門───┤
 *         │ 走廊                               門（東邊大門）
 *   z=-4  ├────門──────────┐      客廳         │
 *         │ 廚房、餐廳     拱門                │
 *   z=2   └───────────門───┴─────落地門────────┘
 *        x=-12            -4                   4
 *
 * 外觀、碰撞盒、活動點都在這一個檔案裡，改格局時三樣一起改。
 */

const H = 2.7;
const T = 0.2;
const DOOR_H = 2.1;

/** 房子的範圍。 */
const X0 = -12;
const X1 = 4;
const Z0 = -12;
const Z1 = 2;

const WALL = {
  ext: '#fbefd8',
  living: '#f6e7c9',
  kitchen: '#f8edd6',
  bath: '#d6ebe6',
  master: '#f3d7cf',
  study: '#dde8cd',
  kids: '#c6e0f6',
};

interface Side {
  color: string;
  /** 外牆：下面是基座，不畫踢腳板。 */
  ext?: boolean;
  /** 下半截貼磁磚（廚房、浴室）。 */
  tile?: string;
  /** 這一側的窗戶掛窗簾。 */
  curtain?: string;
}

interface Opening {
  a: number;
  b: number;
  kind: 'door' | 'arch' | 'window';
  sill?: number;
  top?: number;
  /** 窗台外面的花箱。 */
  planter?: boolean;
  /** 門口掛窗簾（落地門）。 */
  curtain?: string;
}

export interface House {
  /** 牆、地板、家具、院子。 */
  group: THREE.Group;
  /** 天花板和屋頂（除錯時可以藏起來從上面看）。 */
  top: THREE.Object3D;
  colliders: Collider[];
  spots: Spot[];
  hideSpots: HideSpot[];
  tvScreen: THREE.Mesh;
  /** 雲慢慢飄。 */
  update(dt: number): void;
}

const dirTmp = new THREE.Vector3();

/**
 * 一道牆。axis = 'x' 表示沿著 x 走、固定在 z = c；neg／pos 是 -z／+z 那一側的樣子。
 * axis = 'z' 則沿著 z 走、固定在 x = c；neg／pos 是 -x／+x 那一側。
 */
function wall(k: Kit, axis: 'x' | 'z', c: number, a: number, b: number, neg: Side, pos: Side, opens: Opening[] = []) {
  // 一律在自己的座標裡沿 x 畫；沿 z 的牆轉 -90 度，這時自己的 +z 是世界的 -x
  const run = () => {
    const front = axis === 'x' ? pos : neg;
    const back = axis === 'x' ? neg : pos;
    const fwd = k.toWorld(0, 0, 1).sub(k.toWorld(0, 0, 0)).normalize().clone();
    const paint = (_c: THREE.Vector3, n: THREE.Vector3) => {
      const d = dirTmp.copy(n).dot(fwd);
      if (d > 0.5) return front.color;
      if (d < -0.5) return back.color;
      return shade(front.ext ? back.color : front.color, 0.97);
    };
    const sides: [Side, number][] = [
      [front, 1],
      [back, -1],
    ];
    const piece = (x1: number, x2: number, y1: number, y2: number) => {
      if (x2 - x1 < 1e-4 || y2 - y1 < 1e-4) return;
      k.box(x2 - x1, y2 - y1, T, (x1 + x2) / 2, y1, 0, paint, { j: 0.025 });
    };
    /** 實心的那幾段：踢腳板或基座、磁磚。 */
    const dress = (x1: number, x2: number, yTop = H) => {
      const len = x2 - x1;
      if (len < 0.05) return;
      for (const [side, s] of sides) {
        const z = s * (T / 2);
        if (side.ext) {
          k.box(len, 0.32, 0.05, (x1 + x2) / 2, 0, z + s * 0.02, '#d8c6a6', { j: 0.05 });
        } else {
          k.box(len, 0.1, 0.025, (x1 + x2) / 2, 0, z + s * 0.012, C.white, { j: 0.02 });
        }
        if (side.tile && yTop > 0.5) {
          const rows = Math.min(4, Math.floor((yTop - 0.1) / 0.3));
          const n = Math.max(1, Math.round(len / 0.3));
          const w = len / n;
          for (let r = 0; r < rows; r++) {
            for (let i = 0; i < n; i++) {
              const tone = (i + r) % 2 ? 1 : 0.955;
              k.plane(w - 0.012, 0.288, x1 + w * (i + 0.5), 0.1 + 0.3 * r + 0.15, z + s * 0.008, shade(side.tile, tone), { rx: s * 90, j: 0.02 });
            }
          }
        }
      }
    };

    /** 一段實心牆的碰撞盒。 */
    const solid = (len: number, mid: number) => {
      k.block(len, T, mid, 0, H);
      k.colliders[k.colliders.length - 1].wall = true;
    };
    const sorted = [...opens].sort((p, q) => p.a - q.a);
    let x = a;
    for (const o of sorted) {
      piece(x, o.a, 0, H);
      if (o.a - x > 1e-4) solid(o.a - x, (x + o.a) / 2);
      dress(x, o.a);
      const w = o.b - o.a;
      const mid = (o.a + o.b) / 2;
      if (o.kind === 'window') {
        const sill = o.sill ?? 0.9;
        const top = o.top ?? DOOR_H;
        piece(o.a, o.b, 0, sill);
        piece(o.a, o.b, top, H);
        dress(o.a, o.b, sill);
        k.block(w, T, mid, 0, sill);
        // 窗框、窗台、十字窗格、玻璃
        k.box(w + 0.16, 0.05, T + 0.2, mid, sill - 0.02, 0, C.wood);
        k.box(w, 0.06, T + 0.05, mid, top - 0.06, 0, C.white);
        for (const sx of [o.a + 0.03, o.b - 0.03]) k.box(0.06, top - sill, T + 0.05, sx, sill, 0, C.white);
        k.box(0.04, top - sill, 0.05, mid, sill, 0, C.white);
        k.box(w, 0.04, 0.05, mid, (sill + top) / 2 - 0.02, 0, C.white);
        k.box(w - 0.1, top - sill - 0.1, 0.012, mid, sill + 0.05, 0, C.glass, { j: 0.02 }, k.clear);
        for (const [side, s] of sides) {
          const z = s * (T / 2);
          if (side.curtain) {
            k.box(w + 0.5, 0.035, 0.035, mid, top + 0.12, z + s * 0.08, C.woodDark);
            for (const e of [-1, 1]) {
              const cx = mid + e * (w / 2 + 0.04);
              k.box(0.3, top - sill + 0.34, 0.06, cx, sill - 0.2, z + s * 0.07, side.curtain, { j: 0.08 });
              k.box(0.2, 0.3, 0.07, cx - e * 0.08, top - 0.3, z + s * 0.075, shade(side.curtain, 1.08), { j: 0.08 });
              k.box(0.32, 0.05, 0.07, cx, sill + 0.35, z + s * 0.072, C.white);
            }
          }
          if (side.ext && o.planter) {
            k.box(w - 0.1, 0.16, 0.2, mid, sill - 0.24, z + s * 0.14, C.wood);
            const n = Math.max(3, Math.round(w / 0.28));
            for (let i = 0; i < n; i++) {
              const fx = o.a + 0.1 + ((w - 0.2) / (n - 1)) * i;
              k.ball(0.09, 0.07, 0.09, fx, sill - 0.06, z + s * 0.14, C.leaf, 0, { j: 0.12 });
              k.ball(0.055, 0.055, 0.055, fx, sill + 0.02, z + s * 0.16, [C.pink, C.yellow, C.white][i % 3], 0);
            }
          }
        }
      } else {
        piece(o.a, o.b, DOOR_H, H);
        // 門框
        const frame = C.wood;
        for (const sx of [o.a + 0.04, o.b - 0.04]) k.box(0.08, DOOR_H, T + 0.07, sx, 0, 0, frame);
        k.box(w, 0.09, T + 0.07, mid, DOOR_H - 0.09, 0, frame);
        if (o.kind === 'arch') {
          // 上面兩個角削掉，看起來像拱門
          for (const e of [-1, 1]) k.box(0.42, 0.42, T + 0.06, mid + e * (w / 2 - 0.08), DOOR_H - 0.38, 0, frame, { rz: 45 });
        }
        if (o.curtain) {
          for (const [side, s] of sides) {
            if (side.ext) continue;
            const z = s * (T / 2);
            k.box(w + 0.6, 0.035, 0.035, mid, DOOR_H + 0.14, z + s * 0.08, C.woodDark);
            for (const e of [-1, 1]) {
              const cx = mid + e * (w / 2 + 0.08);
              k.box(0.34, DOOR_H + 0.08, 0.06, cx, 0.04, z + s * 0.07, o.curtain, { j: 0.08 });
              k.box(0.36, 0.05, 0.07, cx, 1.0, z + s * 0.072, C.white);
            }
          }
        }
      }
      x = o.b;
    }
    piece(x, b, 0, H);
    if (b - x > 1e-4) solid(b - x, (x + b) / 2);
    dress(x, b);
  };
  if (axis === 'x') k.at(0, c, 0, run);
  else k.at(c, 0, -90, run);
}

/** 木地板：一排一排、長短不一的木條。along = 木條的走向。 */
function planks(k: Kit, x1: number, z1: number, x2: number, z2: number, along: 'x' | 'z', seed: number, tones = ['#d99a5b', '#cf8d4e', '#e0a868', '#c98848']) {
  const rnd = seeded(seed);
  const w = 0.3;
  const [a1, a2, b1, b2] = along === 'x' ? [x1, x2, z1, z2] : [z1, z2, x1, x2];
  for (let b = b1; b < b2 - 1e-6; b += w) {
    const bw = Math.min(w, b2 - b);
    let a = a1 - rnd() * 1.2;
    while (a < a2) {
      const len = 1.1 + rnd() * 1.3;
      const s = Math.max(a, a1);
      const e = Math.min(a + len, a2);
      if (e - s > 0.01) {
        const color = tones[Math.floor(rnd() * tones.length)];
        if (along === 'x') k.plane(e - s, bw, (s + e) / 2, 0.02, b + bw / 2, color, { j: 0.035 });
        else k.plane(bw, e - s, b + bw / 2, 0.02, (s + e) / 2, color, { j: 0.035 });
      }
      a += len;
    }
  }
}

/** 磁磚地板。 */
function tiles(k: Kit, x1: number, z1: number, x2: number, z2: number, size: number, colA: string, colB: string) {
  const nx = Math.round((x2 - x1) / size);
  const nz = Math.round((z2 - z1) / size);
  const sx = (x2 - x1) / nx;
  const sz = (z2 - z1) / nz;
  k.plane(x2 - x1, z2 - z1, (x1 + x2) / 2, 0.016, (z1 + z2) / 2, shade(colA, 0.86));
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      k.plane(sx - 0.025, sz - 0.025, x1 + sx * (i + 0.5), 0.02, z1 + sz * (j + 0.5), (i + j) % 2 ? colA : colB, { j: 0.025 });
    }
  }
}

function spot(list: Spot[], kind: ActivityKind, x: number, z: number, faceDeg: number) {
  list.push({ x, z, kind, face: (faceDeg * Math.PI) / 180 });
}

/** 面向某個點要轉幾度。 */
function faceTo(x: number, z: number, tx: number, tz: number) {
  return (Math.atan2(tx - x, tz - z) * 180) / Math.PI;
}

export function buildHouse(): House {
  const k = new Kit();
  const top = new Kit();
  const sky = new Kit();
  const spots: Spot[] = [];
  const hideSpots: HideSpot[] = [];
  const curtains: THREE.Object3D[] = [];
  const rnd = seeded(2024);

  /** 躲貓貓的點：簾子、擋視線的薄片，還有活動點。 */
  const peek = (x: number, z: number, faceDeg: number, cloth: string, trim: string) => {
    spot(spots, 'peek', x, z, faceDeg);
    const c = buildCurtain(cloth, trim);
    c.position.set(x, 0, z);
    c.rotation.y = (faceDeg * Math.PI) / 180;
    curtains.push(c);
    // 簾子只擋視線，不擋路：狗要能從後面走出來。
    // 擋的範圍比布窄一點：狗縮在後面時整隻被擋住，探出半個身體時就打得到。
    k.at(x, z, faceDeg, () => {
      k.block(0.64, 0.1, -0.68, 0.66, 1.44);
      k.colliders[k.colliders.length - 1].veil = true;
    });
  };

  // ════════ 房子 ════════
  const ext: Side = { color: WALL.ext, ext: true };

  // 地板
  planks(k, -4, -5.6, X1, Z1, 'x', 11);
  planks(k, X0, -5.6, -4, -4, 'x', 12);
  tiles(k, X0, -4, -4, Z1, 0.6, '#f6ecd6', '#efe0c2');
  tiles(k, X0, Z0, -8.4, -5.6, 0.6, '#eef6f4', '#d7ebe8');
  planks(k, -8.4, Z0, -2.6, -5.6, 'z', 13, ['#d8a46c', '#cf9860', '#e2b27c', '#c89058']);
  planks(k, -2.6, Z0, 0.8, -5.6, 'z', 14);
  planks(k, 0.8, Z0, X1, -5.6, 'z', 15, ['#e3bd8a', '#dab17c', '#ecc998', '#d4a972']);

  // 外牆（每個房間一段，內側才能各自上色）
  // 北牆
  wall(k, 'x', Z0, X0 - T / 2, -8.4, ext, { color: WALL.bath, tile: '#f2f8f7' }, [{ a: -10.2, b: -9.2, kind: 'window', sill: 1.35, top: 2.05 }]);
  wall(k, 'x', Z0, -8.4, -2.6, ext, { color: WALL.master, curtain: '#e9a6a0' }, [{ a: -6.3, b: -4.7, kind: 'window', sill: 1.2, planter: true }]);
  wall(k, 'x', Z0, -2.6, 0.8, ext, { color: WALL.study, curtain: '#8fb98a' }, [{ a: -1.7, b: -0.1, kind: 'window', sill: 1.0, planter: true }]);
  wall(k, 'x', Z0, 0.8, X1 + T / 2, ext, { color: WALL.kids }, []);
  // 南牆
  wall(k, 'x', Z1, X0 - T / 2, -4, { color: WALL.kitchen, tile: '#fffaf0', curtain: '#f2c230' }, ext, [
    { a: -10.6, b: -8.4, kind: 'window', sill: 1.1, planter: true },
    { a: -5.8, b: -4.5, kind: 'door' },
  ]);
  wall(k, 'x', Z1, -4, X1 + T / 2, { color: WALL.living, curtain: '#f29a8a' }, ext, [
    { a: -3.3, b: -2.2, kind: 'window', sill: 0.9, planter: true },
    { a: -1.5, b: 1.5, kind: 'door', curtain: '#f29a8a' },
    { a: 2.2, b: 3.3, kind: 'window', sill: 0.9, planter: true },
  ]);
  // 西牆
  wall(k, 'z', X0, Z0 + T / 2, -5.6, ext, { color: WALL.bath, tile: '#f2f8f7' }, []);
  wall(k, 'z', X0, -5.6, -4, ext, { color: WALL.living }, [{ a: -5.3, b: -4.3, kind: 'window', sill: 1.0 }]);
  wall(k, 'z', X0, -4, Z1 - T / 2, ext, { color: WALL.kitchen, tile: '#fffaf0', curtain: '#f2c230' }, [{ a: -3.0, b: -1.7, kind: 'window', sill: 1.1 }]);
  // 東牆
  wall(k, 'z', X1, Z0 + T / 2, -5.6, { color: WALL.kids, curtain: '#7fb0dc' }, ext, [{ a: -8.9, b: -7.3, kind: 'window', sill: 0.9, planter: true }]);
  wall(k, 'z', X1, -5.6, Z1 - T / 2, { color: WALL.living, curtain: '#f29a8a' }, ext, [
    { a: -5.45, b: -4.15, kind: 'door' },
    { a: -2.4, b: -0.2, kind: 'window', sill: 0.9, planter: true },
  ]);

  // 隔間牆
  wall(k, 'x', -5.6, X0, -8.4, { color: WALL.bath, tile: '#f2f8f7' }, { color: WALL.living }, [{ a: -10.6, b: -9.2, kind: 'door' }]);
  wall(k, 'x', -5.6, -8.4, -2.6, { color: WALL.master }, { color: WALL.living }, [{ a: -6.2, b: -4.8, kind: 'door' }]);
  wall(k, 'x', -5.6, -2.6, 0.8, { color: WALL.study }, { color: WALL.living }, [{ a: -2.4, b: -1.0, kind: 'door' }]);
  wall(k, 'x', -5.6, 0.8, X1, { color: WALL.kids }, { color: WALL.living }, [{ a: 2.4, b: 3.8, kind: 'door' }]);
  wall(k, 'x', -4, X0, -4, { color: WALL.living }, { color: WALL.kitchen, tile: '#fffaf0' }, [{ a: -9.0, b: -7.6, kind: 'door' }]);
  wall(k, 'z', -4, -4, Z1, { color: WALL.kitchen }, { color: WALL.living }, [{ a: -2.4, b: 0.4, kind: 'arch' }]);
  wall(k, 'z', -8.4, Z0, -5.6, { color: WALL.bath, tile: '#f2f8f7' }, { color: WALL.master }, []);
  wall(k, 'z', -2.6, Z0, -5.6, { color: WALL.master }, { color: WALL.study }, []);
  wall(k, 'z', 0.8, Z0, -5.6, { color: WALL.study }, { color: WALL.kids }, []);

  // 屋頂、天花板
  {
    const cx = (X0 + X1) / 2;
    const cz = (Z0 + Z1) / 2;
    const span = Z1 - Z0;
    const rise = 2.2;
    const over = 0.6;
    top.plane(X1 - X0, span, cx, H - 0.002, cz, '#fbf6ea', { rx: 180, j: 0.015 });
    const a = Math.atan2(rise, span / 2);
    const ang = (a * 180) / Math.PI;
    const run = span / 2 + over;
    const slope = run / Math.cos(a);
    const len = X1 - X0 + over * 2;
    for (const s of [-1, 1]) {
      // 斜面的中心：從屋脊往下走半片
      const zc = cz + (s * run) / 2;
      const yc = H + rise - (run / 2) * Math.tan(a) + 0.1;
      top.box(len, 0.14, slope, cx, yc - 0.07, zc, (_c, n) => (n.y > 0.3 ? '#d9765a' : '#f3e3c8'), { rx: s * ang, j: 0.03 });
      const rows = 9;
      const cols = 14;
      for (let r = 0; r < rows; r++) {
        for (let i = 0; i < cols; i++) {
          const u = (i + 0.5) / cols - 0.5;
          const v = ((r + 0.5) / rows - 0.5) * slope;
          const tone = (r % 2 ? 0.93 : 1.03) * (0.96 + ((i * 7 + r * 3) % 5) * 0.02);
          top.plane(len / cols - 0.03, slope / rows - 0.02, cx + u * len, yc + 0.075 - s * v * Math.sin(a), zc + v * Math.cos(a), shade('#e0795c', tone), { rx: s * ang, j: 0.04 });
        }
      }
    }
    top.box(len, 0.14, 0.32, cx, H + rise + 0.08, cz, '#c9644a');
    for (const x of [X0 - T / 2 + 0.01, X1 + T / 2 - 0.01]) I.gable(top, span + T, rise, T, x, H, cz, WALL.ext, 90);
    top.box(0.8, 1.6, 0.8, -7, H + 1.3, -2.6, '#c9644a', { j: 0.08 });
    top.box(0.96, 0.12, 0.96, -7, H + 2.9, -2.6, '#d8c6a6');
  }

  // ════════ 廚房、餐廳 ════════
  k.at(-11.53, -3.45, 90, () => I.fridge(k));
  k.at(-11.58, -2.3, 90, () => I.counter(k, 1.5, true));
  k.at(-11.57, -1.17, 90, () => I.stove(k));
  k.at(-11.58, 0.2, 90, () => {
    I.counter(k, 2.0);
    k.at(-0.5, -0.1, 0, () => I.utensilCrock(k, 0.91));
    k.box(0.36, 0.03, 0.26, 0.4, 0.91, 0, C.woodLight);
    k.ball(0.06, 0.06, 0.06, 0.34, 0.99, 0, C.red, 0);
    k.ball(0.055, 0.055, 0.055, 0.47, 0.985, 0.03, '#f29a3e', 0);
  });
  k.at(-9.6, 1.58, 180, () => {
    I.counter(k, 3.34);
    k.at(1.2, 0, 0, () => I.plant(k, 0.3, '#e9c46a', false), 0.91);
    k.cyl(0.1, 0.09, 0.18, -1.2, 0.91, -0.05, C.steel, 8);
    k.box(0.3, 0.2, 0.22, 0.3, 0.91, -0.08, C.white);
    k.box(0.22, 0.02, 0.02, 0.3, 1.11, -0.08, C.dark);
  });
  // 牆上的層板、罐子（概念圖）
  k.at(X0 + T / 2, 0.2, 90, () => I.wallShelf(k, 1.4, 1.55));
  k.at(-7.2, Z1 - T / 2, 180, () => I.wallShelf(k, 1.0, 1.5));
  k.at(-7.0, -1.3, 0, () => I.diningTable(k));
  k.at(-7.0, -1.3, 0, () => I.pendant(k, H, '#f2c230', 0.7));
  k.at(-4.5, -3.5, 0, () => I.trashBin(k));
  k.at(-10.55, -2.3, 90, () => I.bathMat(k, '#e58f6b'));
  k.at(-6.6, Z1 - T / 2 - 0.25, 0, () => I.plant(k, 0.9));
  k.at(-6.0, -4 + T / 2, 0, () => I.picture(k, 0.6, 0.5, 1.35, 'bone'));
  // 煮飯的狗站在爐子前面，面向爐子
  k.at(-10.93, -1.17, 90, () => I.stepStool(k));
  spot(spots, 'cook', -10.93, -1.17, -90);

  // ════════ 客廳 ════════
  k.at(0.7, -5.26, 0, () => I.tvUnit(k));
  k.at(0.7, -2.9, 0, () => I.rectRug(k, 3.4, 2.5, C.purple));
  k.at(0.7, -1.35, 180, () => {
    I.sofa(k);
    I.pillow(k, 0.78, 0.46, -0.1, C.yellow, 10);
  });
  k.at(0.7, -3.0, 0, () => I.coffeeTable(k));
  k.at(2.5, -3.2, 0, () => I.pouf(k));
  k.at(-2.7, -2.9, 90, () => I.armchair(k));
  k.at(-3.45, -2.05, 0, () => I.floorLamp(k));
  k.at(-3.72, -3.55, 90, () => I.bookshelf(k, 0.8, 1.3, 0.34, 3));
  k.at(3.65, -1.3, -90, () => {
    I.dresser(k, 1.5);
    k.at(0.1, 0, 0, () => I.boombox(k, 0.84));
    k.at(-0.55, 0, 0, () => I.plant(k, 0.35, '#7fb0dc', false), 0.84);
  });
  k.at(-3.1, 1.1, 0, () => I.dogBed(k));
  k.at(-2.2, 1.55, 30, () => I.foodBowl(k));
  k.at(-1.85, 1.6, -20, () => I.foodBowl(k, C.drawer));
  k.at(3.5, 1.45, 0, () => I.plant(k, 1.2));
  k.at(-0.95, -5.25, 0, () => I.plant(k, 0.8, '#e9c46a'));
  k.at(0.7, -2.4, 0, () => I.pendant(k, H, '#ffd9a0', 0.5));
  k.at(-3.9, -3.2, 90, () => I.picture(k, 0.7, 0.55, 1.5, 'sun'));
  k.at(-2.75, 1.9, 180, () => I.picture(k, 0.5, 0.5, 1.45, 'paw'));
  k.at(3.9, -3.3, -90, () => I.picture(k, 0.55, 0.7, 1.35, 'hill'));
  // 門邊的鞋櫃
  k.at(3.68, -3.55, -90, () => {
    k.box(0.9, 0.5, 0.34, 0, 0, 0, C.wood);
    k.box(0.94, 0.03, 0.38, 0, 0.5, 0, C.woodLight);
    k.box(0.12, 0.08, 0.24, -0.22, 0.53, 0, C.red);
    k.box(0.12, 0.08, 0.24, -0.06, 0.53, 0, C.red);
    k.block(0.94, 0.38, 0, 0, 0.7);
  });
  spot(spots, 'tv', 0.25, -1.52, 180);
  spot(spots, 'tv', 2.5, -3.2, faceTo(2.5, -3.2, 0.7, -5.2));
  spot(spots, 'read', -2.66, -2.9, 90);
  spot(spots, 'music', 2.6, 0.5, -125);
  spot(spots, 'sleep', -3.1, 1.1, 70);

  // 走廊
  k.at(-11.65, -4.8, 90, () => {
    I.dresser(k, 0.9);
    k.at(0, 0, 0, () => I.plant(k, 0.4, '#7fb0dc', false), 0.84);
  });
  k.at(-6.8, -4 - T / 2, 180, () => I.picture(k, 0.5, 0.4, 1.4, 'hill'));
  k.at(-10.6, -4 - T / 2, 180, () => I.picture(k, 0.4, 0.5, 1.4, 'paw'));
  k.at(-7.6, -4.8, 0, () => I.pendant(k, H, '#ffe6a3', 0.35));

  // ════════ 浴室 ════════
  k.at(-11.4, -11.49, 0, () => I.shower(k));
  k.at(-11.47, -9.9, 90, () => I.bathtub(k));
  k.at(-11.48, -7.3, 90, () => I.toilet(k));
  k.at(-10.65, -7.3, 0, () => I.bathMat(k));
  k.at(X0 + T / 2, -6.6, 90, () => I.toiletPaper(k));
  k.at(X0 + T / 2, -8.3, 90, () => I.towelRing(k));
  k.at(-8.75, -8.3, -90, () => I.vanity(k));
  k.at(-8.85, -6.2, 0, () => I.trashBin(k, '#c9a0dc'));
  k.at(-8.9, -11.4, 0, () => I.plant(k, 0.8, '#7fb0dc'));
  k.at(-10.0, -9.0, 0, () => I.pendant(k, H, '#e9f3f1', 0.3));
  spot(spots, 'toilet', -11.45, -7.3, 90);
  peek(-10.9, -11.8, 0, '#9fd3e6', '#c9ccd4');

  // ════════ 主臥 ════════
  k.at(-5.5, -10.72, 0, () => I.bed(k, 1.8, 2.1, '#8fb6dc'));
  k.at(-6.95, -11.62, 0, () => I.nightstand(k));
  k.at(-4.05, -11.62, 0, () => I.nightstand(k));
  k.at(-7.96, -9.0, 90, () => I.wardrobe(k));
  k.at(-2.96, -8.7, -90, () => {
    I.dresser(k, 1.2);
    k.at(0.15, 0, 0, () => I.boombox(k, 0.84));
    // 鏡子
    k.box(0.7, 0.8, 0.03, -0.1, 1.05, -0.2, C.wood);
    k.box(0.62, 0.72, 0.01, -0.1, 1.09, -0.183, '#cfeaf5', { j: 0.03 });
  });
  k.at(-5.5, -8.3, 0, () => I.rectRug(k, 2.6, 1.5, '#f0a3a3'));
  k.at(-7.85, -6.2, 0, () => I.plant(k, 1.1));
  k.at(-5.5, -8.6, 0, () => I.pendant(k, H, '#f6c9c0', 0.45));
  k.at(-8.4 + T / 2, -7.2, 90, () => I.picture(k, 0.6, 0.5, 1.45, 'hill'));
  // 衣櫥凹間
  k.at(-3.2, -5.6 - T / 2, 180, () => I.closetRail(k, 0.95));
  spot(spots, 'sleep', -5.5, -10.55, 180);
  spot(spots, 'music', -4.4, -8.2, 20);
  peek(-3.7, -5.8, 180, '#e9a6a0', '#8a5a34');

  // ════════ 書房 ════════
  k.at(-0.9, -11.59, 0, () => I.desk(k));
  k.at(0.53, -9.3, -90, () => I.bookshelf(k, 2.4, 1.95, 0.34, 1));
  k.at(-1.15, -8.6, 0, () => I.roundRug(k, 1.2));
  k.at(0.1, -6.35, 180, () => I.armchair(k, '#6fae8c'));
  k.at(-0.6, -6.0, 0, () => I.floorLamp(k, '#ffd9a0'));
  k.at(-2.15, -11.45, 0, () => I.plant(k, 1.0, '#e9c46a'));
  k.at(-2.6 + T / 2, -8.0, 90, () => I.picture(k, 0.7, 0.55, 1.45, 'sun'));
  k.at(-2.3, -6.6, 0, () => {
    k.box(0.4, 0.5, 0.4, 0, 0, 0, C.wood);
    I.globe(k, 0.5);
    k.block(0.4, 0.4, 0, 0, 0.8);
  });
  k.at(-1.0, -9.0, 0, () => I.pendant(k, H, '#d6ecc0', 0.45));
  spot(spots, 'read', -1.15, -8.6, 0);
  spot(spots, 'read', 0.1, -6.39, 180);

  // ════════ 小孩房 ════════
  k.at(3.3, -10.82, 0, () => I.bed(k, 1.0, 2.0, '#f2c230'));
  k.at(2.38, -11.62, 0, () => I.nightstand(k));
  k.at(1.15, -10.7, 90, () => I.toyChest(k));
  k.at(1.08, -9.1, 90, () => I.bookshelf(k, 1.0, 1.1, 0.34, 2));
  k.at(2.1, -7.9, 0, () => I.rectRug(k, 2.1, 2.0, '#7fc8b8', '#f2c230'));
  k.at(1.45, -8.3, 0, () => I.blocks(k));
  k.at(2.9, -7.1, 0, () => I.ball(k, 0.16, C.red));
  k.at(1.3, -6.2, 0, () => I.ball(k, 0.2, C.drawer, C.yellow));
  k.at(2.2, -8.6, 0, () => I.pendant(k, H, '#f9d56e', 0.45));
  k.at(2.0, Z0 + T / 2, 0, () => I.picture(k, 0.7, 0.55, 1.4, 'bone'));
  spot(spots, 'sleep', 3.3, -10.65, 180);
  spot(spots, 'toy', 2.2, -7.6, 0);

  // ════════ 院子 ════════
  // 草地：一格一格，顏色差一點
  for (let x = -20; x < 20; x++) {
    for (let z = -20; z < 20; z++) {
      if (x >= X0 && x < X1 && z >= Z0 && z < Z1) continue;
      if (x >= 7 && x < 12 && z >= 7 && z < 11) continue;
      const outside = x < -15 || x >= 15 || z < -15 || z >= 15;
      const tone = (outside ? 0.9 : 1) * (0.97 + rnd() * 0.06) * ((x + z) % 2 ? 1 : 0.975);
      k.plane(1, 1, x + 0.5, 0, z + 0.5, shade('#8fd162', tone), { j: 0.03 });
    }
  }
  // 格子外面的大片草地（繞開中間，才不會蓋住水池）
  for (const [w, d, x, z] of [
    [240, 100, 0, -70],
    [240, 100, 0, 70],
    [100, 40, -70, 0],
    [100, 40, 70, 0],
  ]) {
    k.plane(w, d, x, 0, z, shade('#8fd162', 0.9), { j: 0 });
  }

  // 露台
  planks(k, -4, 2.1, 4, 5.0, 'x', 21, ['#dcb98a', '#d2ad7c', '#e6c698']);
  k.at(-2.6, 4.15, 180, () => I.bbq(k));
  k.at(2.5, 3.8, 0, () => I.patioSet(k));
  k.at(-2.6, 3.52, 0, () => I.stepStool(k, C.wood));
  spot(spots, 'cook', -2.6, 3.52, 0);
  // 門口的踏墊
  k.plane(1.4, 0.7, 0, 0.035, 2.55, '#c96f4a', { j: 0.08 });
  k.plane(0.7, 1.1, 4.5, 0.012, -4.8, '#c96f4a', { j: 0.08 });
  k.plane(1.0, 0.6, -5.15, 0.012, 2.5, '#6fae8c', { j: 0.08 });

  // 石板路：起點 → 落地門，大門 → 柵門
  for (const [x, z] of [
    [0.1, 11.2],
    [-0.25, 10.0],
    [0.2, 8.8],
    [-0.15, 7.6],
    [0.15, 6.4],
    [0, 5.5],
  ]) {
    k.at(x, z, rnd() * 60, () => I.steppingStone(k, 0.4));
  }
  for (let x = 5.6; x < 14; x += 1.15) k.at(x, -4.8 + (rnd() - 0.5) * 0.3, rnd() * 60, () => I.steppingStone(k, 0.42));

  // 游泳池和躺椅
  {
    const [px1, pz1, px2, pz2] = [7, 7, 12, 11];
    const cxp = (px1 + px2) / 2;
    const czp = (pz1 + pz2) / 2;
    // 池邊的石板
    for (const [w, d, x, z] of [
      [px2 - px1 + 1, 0.5, cxp, pz1 - 0.25],
      [px2 - px1 + 1, 0.5, cxp, pz2 + 0.25],
      [0.5, pz2 - pz1, px1 - 0.25, czp],
      [0.5, pz2 - pz1, px2 + 0.25, czp],
    ]) {
      const n = Math.round(Math.max(w, d) / 0.5);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n - 0.5;
        k.box(w > d ? w / n - 0.02 : w, 0.07, w > d ? d : d / n - 0.02, x + (w > d ? t * w : 0), 0, z + (w > d ? 0 : t * d), '#e6dfd2', { j: 0.06 });
      }
    }
    // 池壁、池底、水
    k.plane(px2 - px1, pz2 - pz1, cxp, -0.7, czp, '#8fd8ee', { j: 0.05 });
    k.box(px2 - px1, 0.7, 0.05, cxp, -0.7, pz1 - 0.025, '#a9e2f2');
    k.box(px2 - px1, 0.7, 0.05, cxp, -0.7, pz2 + 0.025, '#a9e2f2');
    k.box(0.05, 0.7, pz2 - pz1, px1 - 0.025, -0.7, czp, '#a9e2f2');
    k.box(0.05, 0.7, pz2 - pz1, px2 + 0.025, -0.7, czp, '#a9e2f2');
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 4; j++) k.plane(1, 1, px1 + i + 0.5, -0.1, pz1 + j + 0.5, C.water, { j: 0.07 }, k.clear);
    }
    k.at(10.6, 9.6, 0, () => I.floatRing(k, -0.04));
    k.at(8.3, 8.2, 0, () => k.ball(0.22, 0.22, 0.22, 0, 0.06, 0, (_c, n) => (Math.sin(Math.atan2(n.x, n.z) * 3) > 0 ? C.red : C.white), 1));
    // 扶手
    for (const dz of [-0.25, 0.25]) {
      k.box(0.04, 0.7, 0.04, 12.05, -0.1, 9 + dz, C.steel);
      k.box(0.3, 0.04, 0.04, 12.18, 0.58, 9 + dz, C.steel);
    }
    // 水池只擋路，不擋視線
    k.block(px2 - px1, pz2 - pz1, cxp, czp, 0.7, true);
  }
  for (const x of [7.8, 9.5, 11.2]) {
    k.at(x, 5.2, 0, () => I.lounge(k, x === 9.5 ? '#f29a8a' : C.purple));
    spot(spots, 'sun', x, 5.2, 0);
  }
  k.at(8.65, 4.3, 0, () => I.parasol(k, '#7fb0dc'));
  k.at(10.35, 4.3, 0, () => I.parasol(k, '#f29a8a'));
  k.at(6.0, 9.4, 200, () => I.boombox(k));
  spot(spots, 'music', 5.3, 8.5, 140);

  // 東院：大樹、長椅、狗屋、沙坑、倉庫
  k.at(9.2, -9.6, 0, () => I.tree(k, 4.6, 1.9, 1));
  k.at(9.2, -7.7, 0, () => I.bench(k));
  spot(spots, 'read', 9.2, -7.7, 0);
  k.at(12.6, -2.2, -90, () => I.kennel(k));
  k.at(10.95, -2.2, 0, () => I.dogBed(k, '#7fb0dc'));
  k.at(11.3, -0.9, 40, () => I.foodBowl(k));
  k.at(10.4, -3.3, 60, () => I.bone(k));
  spot(spots, 'sleep', 10.95, -2.2, -100);
  k.at(11.8, 1.9, 0, () => I.sandbox(k));
  k.at(9.3, 1.3, 0, () => I.ball(k, 0.2, C.red));
  spot(spots, 'toy', 8.6, 1.5, 100);
  k.at(12.5, -12.9, 0, () => I.shed(k));
  k.at(10.7, -11.9, 30, () => I.wateringCan(k));
  k.at(13.9, -6.2, -90, () => I.mailbox(k));

  // 西南草地：曬衣架、玩具、菜園、樹
  k.at(-9.2, 3.56, 0, () => I.clothesline(k, 3.8, -0.5, 0.55));
  peek(-8.6, 2.9, 0, '#fdfdfd', '#fbf7ee');
  k.at(-7.6, 7.6, 0, () => I.ball(k, 0.22, C.yellow, C.red));
  spot(spots, 'toy', -8.3, 8.0, 60);
  k.at(-4.6, 10.4, 20, () => I.bone(k));
  k.at(-3.9, 9.6, 0, () => I.ball(k, 0.17, C.drawer));
  spot(spots, 'toy', -4.6, 9.9, 150);
  k.at(-13.0, 12.4, 0, () => {
    I.vegPatch(k, 2.4, 3.2);
    k.block(2.5, 3.3, 0, 0, 0.2);
  });
  k.at(-11.2, 13.5, 0, () => I.wateringCan(k));
  k.at(-12.4, 6.2, 0, () => I.tree(k, 4.4, 1.8, 2));
  k.at(5.6, 12.7, 0, () => I.tree(k, 4.0, 1.6, 3));
  k.at(13.0, 13.0, 0, () => I.tree(k, 3.6, 1.4, 4));
  k.at(-13.3, -13.2, 0, () => I.tree(k, 3.8, 1.5, 5));

  // 灌木和花
  const bushes: [number, number, number, boolean][] = [
    [-13.6, 2.4, 0.7, true],
    [-6.6, 13.3, 0.75, false],
    [2.4, 13.6, 0.7, true],
    [13.6, 4.2, 0.7, false],
    [6.0, 0.6, 0.65, true],
    [5.2, -9.5, 0.7, false],
    [-6.5, -14.1, 0.5, false],
    [0.5, -14.1, 0.5, true],
    [-13.6, -4.6, 0.7, false],
    [13.5, -9.0, 0.7, true],
  ];
  bushes.forEach(([x, z, r, fl], i) => k.at(x, z, i * 47, () => I.bush(k, r, i + 1, fl)));
  // 沿著房子的花圃
  const beds: [number, number, string][] = [
    [-7.0, 2.55, C.yellow],
    [-2.75, 2.5, C.pink],
    [2.75, 2.5, C.yellow],
    [4.55, -1.3, C.pink],
    [4.55, -8.1, C.yellow],
    [4.55, -10.8, C.white],
    [-5.5, -12.55, C.pink],
    [-0.9, -12.55, C.yellow],
    [2.6, -12.55, C.white],
  ];
  beds.forEach(([x, z, col], i) => k.at(x, z, 0, () => I.flowers(k, 4, col, i + 3)));
  // 草地上零星的花
  for (let i = 0; i < 22; i++) {
    const x = -14 + rnd() * 28;
    const z = -14 + rnd() * 28;
    if (x > X0 - 1 && x < X1 + 1 && z > Z0 - 1 && z < Z1 + 3.2) continue;
    if (x > 6 && x < 13 && z > 3.5 && z < 12) continue;
    if (Math.abs(x) < 1.2 && z > 5) continue;
    k.at(x, z, rnd() * 360, () => I.flowers(k, 3, [C.yellow, C.white, C.pink][i % 3], i + 20));
  }
  // 北邊窄巷：垃圾桶、冷氣
  k.at(-10.6, -12.5, 0, () => I.trashBin(k, '#6fae8c'));
  k.at(-10.1, -12.5, 0, () => I.trashBin(k, '#5b8fc7'));
  k.at(2.6, -12.42, 0, () => {
    k.box(0.9, 0.6, 0.36, 0, 0.1, 0, '#e6e6ea');
    k.cyl(0.22, 0.22, 0.02, 0, 0.18, 0.185, C.steel, 8, { rx: 90 });
    k.block(0.9, 0.36, 0, 0, 0.7);
  });

  // 圍籬（最外圈，剛好在地圖邊界外面）
  k.at(0, -14.9, 0, () => I.picketFence(k, 29.8));
  k.at(0, 14.9, 180, () => I.picketFence(k, 29.8));
  k.at(-14.9, 0, 90, () => I.picketFence(k, 29.8));
  k.at(14.9, 0, -90, () => I.picketFence(k, 29.8));
  // 柵門：東邊圍籬正對大門的那一段換個顏色
  k.at(14.86, -4.8, -90, () => {
    k.box(1.5, 1.1, 0.06, 0, 0.02, 0, C.woodLight);
    for (const sx of [-1, 1]) k.box(0.14, 1.3, 0.14, sx * 0.8, 0, 0, C.wood);
    k.box(1.3, 0.08, 0.08, 0, 0.55, 0.04, C.wood, { rz: 30 });
  });

  // 圍籬外面的樹，當背景
  const ring: [number, number][] = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + 0.2;
    const d = 18.5 + rnd() * 3.5;
    ring.push([Math.sin(a) * d * 1.02, Math.cos(a) * d]);
  }
  ring.forEach(([x, z], i) => k.at(x, z, i * 70, () => I.tree(k, 4.2 + rnd() * 2.2, 1.7 + rnd() * 0.8, i + 10, false)));

  // 雲
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rnd();
    const d = 38 + rnd() * 26;
    sky.at(Math.sin(a) * d, Math.cos(a) * d, rnd() * 360, () => I.cloud(sky, 1.6 + rnd() * 1.4, i + 1), 15 + rnd() * 12);
  }

  // ════════ 躲藏點（裝昏迷的狗溜去的地方）════════
  for (const [x, z] of [
    [-5.0, 1.2],
    [0.7, -0.2],
    [-7.7, -7.4],
    [-2.0, -10.4],
    [1.5, -6.4],
    [-9.2, -10.8],
    [-10.6, -4.8],
    [10.4, -13.0],
    [13.9, -0.8],
    [-13.6, 7.4],
    [-8.0, 13.8],
    [9.2, -11.0],
    [-3.0, -13.2],
    [-13.5, -8.5],
    [13.6, 9.0],
    [5.6, 13.9],
  ]) {
    hideSpots.push({ x, z });
  }

  // ════════ 組成網格 ════════
  const group = new THREE.Group();
  group.name = 'house';
  const lambert = new THREE.MeshLambertMaterial({ vertexColors: true });
  const body = new THREE.Mesh(k.solid.build(), lambert);
  body.name = 'houseBody';
  group.add(body);

  const clear = new THREE.Mesh(k.clear.build(), new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false }));
  clear.name = 'houseGlass';
  clear.renderOrder = 2;
  group.add(clear);

  const roof = new THREE.Mesh(top.solid.build(), lambert);
  roof.name = 'houseTop';
  group.add(roof);

  const clouds = new THREE.Mesh(sky.solid.build(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  clouds.name = 'clouds';
  group.add(clouds);

  for (const c of curtains) group.add(c);

  // 電視螢幕：有狗在看的時候會閃
  const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.76), new THREE.MeshBasicMaterial({ color: '#1d2230' }));
  tvScreen.name = 'TVScreen';
  tvScreen.position.set(0.7, 1.14, -5.26 + 0.034);
  group.add(tvScreen);

  return {
    group,
    top: roof,
    colliders: k.colliders,
    spots,
    hideSpots,
    tvScreen,
    update(dt: number) {
      clouds.rotation.y += dt * 0.004;
    },
  };
}
