import * as THREE from 'three';
import type { Kit } from './scene_kit';
import { seeded } from './scene_kit';

/**
 * 場景裡的家具和院子裡的東西。每一個都是「在自己的座標裡畫出來」的函式：
 * 正面朝 +z、地板在 y = 0，用 Kit.at() 擺進房間。
 */

export const C = {
  wood: '#b9793f',
  woodDark: '#8a5a34',
  woodLight: '#d9a066',
  white: '#fbf7ee',
  cream: '#f5e6c8',
  cabinet: '#6fae8c',
  drawer: '#5b8fc7',
  purple: '#a78bd4',
  purpleDark: '#8f72c0',
  yellow: '#f2c230',
  red: '#d9534f',
  pink: '#f0a3a3',
  teal: '#5fb3a8',
  terracotta: '#c96f4a',
  leaf: '#5fae4e',
  leafDark: '#3f8f45',
  leafLight: '#86c95c',
  steel: '#c9ccd4',
  dark: '#2f2f38',
  stone: '#b9bcc2',
  soil: '#7a5a3c',
  sand: '#ecd9a0',
  water: '#59c3e6',
  glass: '#bfe6f5',
};

const tmpC = new THREE.Color();
/** 調亮（k > 1）或調暗（k < 1）。 */
export function shade(color: string, k: number) {
  return '#' + tmpC.set(color).multiplyScalar(k).getHexString();
}

const BOOKS = ['#d9534f', '#5b8fc7', '#f2c230', '#6fae8c', '#a78bd4', '#e58f6b', '#4f9aa8', '#f0a3a3'];

// ── 客廳 ────────────────────────────────────────────────

export function sofa(k: Kit, w = 2.2, color = '#7fb7b2') {
  const half = w / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.cyl(0.035, 0.03, 0.12, sx * (half - 0.1), 0, sz * 0.36, C.woodDark, 5);
  k.box(w, 0.2, 0.9, 0, 0.12, 0, shade(color, 0.86));
  const n = Math.max(1, Math.round((w - 0.4) / 0.62));
  const cw = (w - 0.4) / n;
  for (let i = 0; i < n; i++) {
    const x = -half + 0.2 + cw * (i + 0.5);
    k.box(cw - 0.03, 0.13, 0.64, x, 0.31, 0.11, color, { j: 0.06 });
    k.box(cw - 0.05, 0.38, 0.14, x, 0.43, -0.2, shade(color, 1.05), { rx: -8, j: 0.06 });
  }
  k.box(w, 0.58, 0.2, 0, 0.3, -0.35, shade(color, 0.92));
  for (const sx of [-1, 1]) k.box(0.2, 0.34, 0.9, sx * (half - 0.1), 0.3, 0, shade(color, 0.95));
  k.block(w - 0.4, 0.68, 0, 0.1, 0.44);
  k.block(w, 0.22, 0, -0.35, 0.88);
  for (const sx of [-1, 1]) k.block(0.2, 0.9, sx * (half - 0.1), 0, 0.64);
}

export function pillow(k: Kit, x: number, y: number, z: number, color: string, rz = 10) {
  k.box(0.32, 0.32, 0.1, x, y, z, color, { rx: -18, rz, j: 0.08 });
}

/** 單人沙發椅：木頭椅架加坐墊。 */
export function armchair(k: Kit, color = '#e58f6b') {
  for (const sx of [-1, 1]) {
    k.box(0.07, 0.62, 0.8, sx * 0.44, 0, 0, C.wood);
    k.box(0.1, 0.05, 0.84, sx * 0.44, 0.6, 0, C.woodLight);
  }
  k.box(0.82, 0.08, 0.74, 0, 0.26, 0, C.woodDark);
  k.box(0.9, 0.9, 0.08, 0, 0.1, -0.38, C.wood);
  k.box(0.78, 0.12, 0.66, 0, 0.32, 0.04, color, { j: 0.07 });
  k.box(0.76, 0.5, 0.12, 0, 0.44, -0.28, shade(color, 1.06), { rx: -7, j: 0.07 });
  k.block(0.8, 0.7, 0, 0.04, 0.44);
  k.block(0.95, 0.12, 0, -0.38, 1.0);
  // 扶手不擋狗（牠要能從椅子上跳下來）
  for (const sx of [-1, 1]) k.block(0.1, 0.84, sx * 0.44, 0, 0.6);
}

export function coffeeTable(k: Kit, w = 1.2, d = 0.62) {
  k.box(w, 0.06, d, 0, 0.36, 0, C.woodLight);
  k.box(w - 0.12, 0.03, d - 0.12, 0, 0.14, 0, C.wood);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.06, 0.36, 0.06, sx * (w / 2 - 0.06), 0, sz * (d / 2 - 0.06), C.woodDark);
  // 馬克杯和雜誌
  k.cyl(0.045, 0.04, 0.09, -w * 0.25, 0.42, 0.05, C.red, 6);
  k.box(0.26, 0.015, 0.34, w * 0.2, 0.42, -0.02, C.drawer, { ry: 18 });
  k.box(0.24, 0.015, 0.32, w * 0.2, 0.435, -0.02, C.yellow, { ry: 4 });
  k.block(w, d, 0, 0, 0.42);
}

/** 電視櫃和電視。螢幕另外回傳位置，由場景自己做成會閃的網格。 */
export function tvUnit(k: Kit, w = 2.2) {
  k.box(w, 0.46, 0.45, 0, 0.06, 0, C.wood);
  k.box(w + 0.04, 0.04, 0.49, 0, 0.52, 0, C.woodLight);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.06, 0.06, 0.06, sx * (w / 2 - 0.1), 0, sz * 0.16, C.woodDark);
  const n = 3;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (w / n) * (i + 0.5);
    k.box(w / n - 0.08, 0.32, 0.02, x, 0.13, 0.226, i === 1 ? C.drawer : shade(C.wood, 1.12));
    k.box(0.1, 0.03, 0.03, x, 0.28, 0.245, C.woodDark);
  }
  // 電視
  k.box(0.5, 0.03, 0.22, 0, 0.56, 0, C.dark);
  k.box(0.08, 0.12, 0.05, 0, 0.59, 0, C.dark);
  k.box(1.5, 0.88, 0.06, 0, 0.7, 0, C.dark);
  // 喇叭和小盆栽
  k.box(0.16, 0.3, 0.16, -w / 2 + 0.16, 0.56, 0, '#4a4a55');
  k.cyl(0.05, 0.05, 0.02, -w / 2 + 0.16, 0.64, 0.082, C.steel, 8, { rx: 90 });
  k.block(w + 0.04, 0.5, 0, 0, 1.6);
}

/** 圓形拼布地毯（概念圖裡紫色那一塊）。 */
export function roundRug(k: Kit, r = 1.3, color = C.purple) {
  k.cyl(r, r, 0.025, 0, 0.012, 0, color, 12, { j: 0.07 });
  const rnd = seeded(Math.round(r * 1000));
  const patch = ['#f0b89a', '#a8d0b8', '#f3d98a', '#9fc4e8'];
  for (let i = 0; i < 4; i++) {
    const a = rnd() * Math.PI * 2;
    const d = r * (0.25 + rnd() * 0.5);
    k.plane(r * 0.22, r * 0.2, Math.sin(a) * d, 0.04, Math.cos(a) * d, patch[i], { ry: rnd() * 90 });
  }
}

export function rectRug(k: Kit, w: number, d: number, color: string, border = C.white) {
  k.plane(w, d, 0, 0.022, 0, border);
  k.plane(w - 0.24, d - 0.24, 0, 0.03, 0, color, { j: 0.07 });
  k.plane(w - 0.7, d - 0.7, 0, 0.036, 0, shade(color, 1.12), { j: 0.05 });
}

export function plant(k: Kit, h = 0.8, pot = C.terracotta, solid = true) {
  const pr = 0.13 + h * 0.06;
  const ph = 0.2 + h * 0.08;
  k.cyl(pr, pr * 0.72, ph, 0, 0, 0, pot, 6);
  k.cyl(pr * 1.08, pr * 1.08, 0.035, 0, ph - 0.02, 0, shade(pot, 1.12), 6);
  k.cyl(pr * 0.9, pr * 0.9, 0.01, 0, ph + 0.012, 0, C.soil, 6);
  const rnd = seeded(Math.round(h * 977 + pr * 131));
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 360 + rnd() * 30;
    const lean = 18 + rnd() * 34;
    const len = h * (0.55 + rnd() * 0.45);
    const col = [C.leaf, C.leafDark, C.leafLight][i % 3];
    const half = len / 2;
    const lr = (lean * Math.PI) / 180;
    // 葉子從盆子中心往外倒：轉的是葉子的中心，所以把根部移回原點
    k.at(0, 0, a, () => k.cyl(0.001, 0.055 + h * 0.02, len, 0, -half * (1 - Math.cos(lr)), half * Math.sin(lr), col, 4, { rx: lean, j: 0.1 }), ph);
  }
  if (solid) k.block(pr * 2.2, pr * 2.2, 0, 0, ph + h * 0.6);
}

export function floorLamp(k: Kit, shadeColor = '#ffe6a3') {
  k.cyl(0.16, 0.18, 0.04, 0, 0, 0, C.woodDark, 8);
  k.cyl(0.02, 0.02, 1.35, 0, 0.04, 0, C.woodDark, 5);
  k.cyl(0.14, 0.24, 0.3, 0, 1.36, 0, shadeColor, 8, { j: 0.03 });
  k.block(0.3, 0.3, 0, 0, 1.6);
}

export function tableLamp(k: Kit, y: number, shadeColor = '#ffe6a3') {
  k.cyl(0.07, 0.08, 0.03, 0, y, 0, C.woodDark, 6);
  k.cyl(0.015, 0.015, 0.2, 0, y + 0.03, 0, C.woodDark, 4);
  k.cyl(0.08, 0.14, 0.17, 0, y + 0.22, 0, shadeColor, 6, { j: 0.03 });
}

/** 天花板的吊燈。 */
export function pendant(k: Kit, ceiling: number, color = '#ffe6a3', drop = 0.5) {
  k.cyl(0.008, 0.008, drop, 0, ceiling - drop, 0, C.dark, 4);
  k.cyl(0.08, 0.26, 0.2, 0, ceiling - drop - 0.2, 0, color, 8, { j: 0.03 });
  k.ball(0.07, 0.07, 0.07, 0, ceiling - drop - 0.2, 0, '#fff7d6', 0);
}

export function bookshelf(k: Kit, w = 1.2, h = 1.9, d = 0.34, seed = 1) {
  const rnd = seeded(seed * 7919);
  k.box(w, h, 0.03, 0, 0, -d / 2 + 0.015, shade(C.wood, 0.85));
  for (const sx of [-1, 1]) k.box(0.05, h, d, sx * (w / 2 - 0.025), 0, 0, C.wood);
  const rows = Math.max(2, Math.round(h / 0.42));
  const gap = (h - 0.05) / rows;
  for (let r = 0; r <= rows; r++) k.box(w - 0.06, 0.04, d, 0, r * gap, 0, C.woodLight);
  for (let r = 0; r < rows; r++) {
    const y = r * gap + 0.04;
    let x = -w / 2 + 0.08;
    const style = (r + seed) % 3;
    if (style === 2) {
      // 收納盒
      while (x < w / 2 - 0.3) {
        k.box(0.26, gap * 0.62, d * 0.8, x + 0.13, y, 0.01, shade('#c79a6a', 0.9 + rnd() * 0.2));
        k.box(0.1, 0.03, 0.02, x + 0.13, y + gap * 0.4, d * 0.41, C.woodDark);
        x += 0.31;
      }
      continue;
    }
    while (x < w / 2 - 0.12) {
      if (rnd() < 0.14) {
        x += 0.1;
        continue;
      }
      const bw = 0.045 + rnd() * 0.04;
      const bh = gap * (0.55 + rnd() * 0.3);
      const lean = rnd() < 0.12 ? 12 : 0;
      k.box(bw, bh, d * 0.7, x + bw / 2, y, 0, BOOKS[Math.floor(rnd() * BOOKS.length)], { rz: -lean, j: 0.06 });
      x += bw + 0.006 + (lean ? 0.05 : 0);
    }
  }
  k.block(w, d, 0, 0, h);
}

/** 掛在牆上的畫。在自己的座標裡，牆面是 z = 0，畫朝 +z。 */
export function picture(k: Kit, w: number, h: number, y: number, kind: 'sun' | 'bone' | 'hill' | 'paw' = 'sun') {
  k.box(w, h, 0.03, 0, y, 0.015, C.wood);
  const bg = { sun: '#bfe3f7', bone: '#f6d9cf', hill: '#cfe8d0', paw: '#f3e2b0' }[kind];
  k.box(w - 0.08, h - 0.08, 0.01, 0, y + 0.04, 0.032, bg, { j: 0.02 });
  const cy = y + h / 2;
  if (kind === 'sun') {
    k.cyl(0.07, 0.07, 0.01, w * 0.12, cy + h * 0.1, 0.04, C.yellow, 8, { rx: 90 });
    k.box(w - 0.08, h * 0.22, 0.012, 0, y + 0.04, 0.036, C.leafLight);
  } else if (kind === 'hill') {
    k.cyl(w * 0.3, w * 0.3, 0.01, -w * 0.1, y + 0.02, 0.036, C.leaf, 8, { rx: 90 });
    k.cyl(w * 0.2, w * 0.2, 0.01, w * 0.2, y, 0.04, C.leafDark, 8, { rx: 90 });
  } else if (kind === 'bone') {
    k.box(w * 0.4, 0.05, 0.012, 0, cy - 0.025, 0.04, C.white, { rz: 20 });
    for (const s of [-1, 1]) k.cyl(0.04, 0.04, 0.012, s * w * 0.2, cy + s * w * 0.073 - 0.0, 0.04, C.white, 6, { rx: 90 });
  } else {
    k.cyl(0.06, 0.06, 0.012, 0, cy - 0.05, 0.04, C.woodDark, 7, { rx: 90 });
    for (const dx of [-0.08, -0.027, 0.027, 0.08]) k.cyl(0.024, 0.024, 0.012, dx, cy + 0.045 - Math.abs(dx) * 0.3, 0.04, C.woodDark, 6, { rx: 90 });
  }
}

/** 牆上的層板和罐子（概念圖廚房那一排）。牆面是 z = 0。 */
export function wallShelf(k: Kit, w: number, y: number, jars = true) {
  k.box(w, 0.04, 0.2, 0, y, 0.1, C.wood);
  for (const sx of [-1, 1]) k.box(0.04, 0.14, 0.16, sx * (w / 2 - 0.1), y - 0.14, 0.08, C.woodDark);
  if (!jars) return;
  const cols = [C.terracotta, '#4f9aa8', '#d9a066'];
  cols.forEach((c, i) => {
    const x = -w / 2 + (w / cols.length) * (i + 0.5);
    k.cyl(0.065, 0.065, 0.15, x, y + 0.04, 0.1, c, 6);
    k.cyl(0.07, 0.07, 0.03, x, y + 0.19, 0.1, shade(c, 0.8), 6);
  });
}

/** 收音機／喇叭，聽音樂的狗旁邊放一台。 */
export function boombox(k: Kit, y = 0) {
  k.box(0.5, 0.26, 0.16, 0, y, 0, '#e2574c');
  for (const sx of [-1, 1]) {
    k.cyl(0.085, 0.085, 0.02, sx * 0.15, y + 0.13, 0.085, C.dark, 8, { rx: 90 });
    k.cyl(0.035, 0.035, 0.022, sx * 0.15, y + 0.13, 0.09, C.steel, 6, { rx: 90 });
  }
  k.box(0.12, 0.06, 0.02, 0, y + 0.16, 0.085, C.cream);
  k.box(0.4, 0.02, 0.03, 0, y + 0.31, 0, C.dark);
  for (const sx of [-1, 1]) k.box(0.02, 0.07, 0.03, sx * 0.19, y + 0.26, 0, C.dark);
}

/** 狗窩墊：圓圓的一圈。 */
export function dogBed(k: Kit, color = '#e58f6b') {
  k.cyl(0.52, 0.55, 0.1, 0, 0, 0, shade(color, 0.85), 10);
  k.cyl(0.4, 0.4, 0.04, 0, 0.08, 0, C.cream, 10, { j: 0.06 });
  for (let i = 0; i < 10; i++) {
    if (i === 0) continue;
    const a = (i / 10) * Math.PI * 2;
    k.ball(0.14, 0.11, 0.14, Math.sin(a) * 0.47, 0.13, Math.cos(a) * 0.47, color, 0, { j: 0.1 });
  }
}

/** 懶骨頭／圓凳。 */
export function pouf(k: Kit, color = '#f2c230') {
  k.cyl(0.3, 0.34, 0.3, 0, 0, 0, color, 8, { j: 0.08 });
  k.cyl(0.2, 0.3, 0.04, 0, 0.3, 0, shade(color, 1.08), 8);
  k.block(0.62, 0.62, 0, 0, 0.32);
}

// ── 廚房 ────────────────────────────────────────────────

/** 流理台。背面貼牆（z = -0.32），正面朝 +z。 */
export function counter(k: Kit, len: number, sink = false) {
  k.box(len, 0.08, 0.5, 0, 0, 0.02, shade(C.cabinet, 0.6));
  k.box(len, 0.78, 0.6, 0, 0.08, 0, C.cabinet);
  k.box(len + 0.02, 0.05, 0.66, 0, 0.86, 0.01, C.woodLight);
  const n = Math.max(1, Math.round(len / 0.62));
  const w = len / n;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + w * (i + 0.5);
    k.box(w - 0.07, 0.16, 0.02, x, 0.66, 0.305, C.drawer);
    k.box(0.14, 0.025, 0.03, x, 0.73, 0.325, C.steel);
    k.box(w - 0.07, 0.5, 0.02, x, 0.12, 0.305, shade(C.cabinet, 1.12));
    k.box(0.03, 0.12, 0.03, x + w * 0.3, 0.42, 0.325, C.steel);
  }
  if (sink) {
    k.box(0.56, 0.02, 0.4, 0, 0.905, 0.02, C.steel);
    k.box(0.48, 0.02, 0.32, 0, 0.9, 0.02, shade(C.steel, 0.7));
    k.cyl(0.018, 0.018, 0.22, 0, 0.91, -0.2, C.steel, 5);
    k.box(0.03, 0.03, 0.16, 0, 1.11, -0.13, C.steel);
  }
  k.block(len, 0.64, 0, 0, 0.92);
}

/** 瓦斯爐和烤箱（概念圖那台白色的）。 */
export function stove(k: Kit) {
  k.box(0.76, 0.9, 0.62, 0, 0, 0, C.white);
  k.box(0.78, 0.03, 0.64, 0, 0.9, 0, C.dark);
  for (const [x, z] of [
    [-0.19, -0.14],
    [0.19, -0.14],
    [-0.19, 0.14],
    [0.19, 0.14],
  ]) {
    k.cyl(0.1, 0.1, 0.02, x, 0.93, z, '#4a4a55', 6);
  }
  k.box(0.56, 0.36, 0.02, 0, 0.2, 0.315, '#4a4a55');
  k.box(0.42, 0.2, 0.01, 0, 0.3, 0.33, C.dark);
  k.box(0.5, 0.035, 0.04, 0, 0.6, 0.34, C.steel);
  for (const x of [-0.22, 0, 0.22]) k.cyl(0.04, 0.04, 0.04, x, 0.74, 0.31, C.red, 6, { rx: 90 });
  // 抽油煙機
  k.box(0.8, 0.14, 0.5, 0, 1.75, -0.06, C.steel);
  k.box(0.3, 0.8, 0.26, 0, 1.89, -0.18, shade(C.steel, 0.9));
  k.block(0.78, 0.64, 0, 0, 0.92);
}

export function fridge(k: Kit) {
  k.box(0.8, 1.86, 0.7, 0, 0.04, 0, '#cfe8e0');
  k.box(0.76, 0.02, 0.02, 0, 1.25, 0.352, shade('#cfe8e0', 0.75));
  k.box(0.04, 0.4, 0.04, -0.3, 1.36, 0.37, C.steel);
  k.box(0.04, 0.6, 0.04, -0.3, 0.55, 0.37, C.steel);
  // 磁鐵和便條
  k.box(0.12, 0.14, 0.01, 0.14, 1.45, 0.356, C.yellow, { rz: 6 });
  k.box(0.06, 0.06, 0.012, 0.2, 1.64, 0.356, C.red);
  k.box(0.07, 0.07, 0.012, 0.02, 1.62, 0.356, C.drawer);
  k.block(0.8, 0.7, 0, 0, 1.9);
}

/** 插著木湯匙的黃色罐子。 */
export function utensilCrock(k: Kit, y: number) {
  k.cyl(0.07, 0.065, 0.13, 0, y, 0, C.yellow, 6);
  for (const [dx, rz] of [
    [-0.03, 12],
    [0.0, -4],
    [0.035, -16],
  ]) {
    k.box(0.016, 0.2, 0.016, dx, y + 0.1, 0, C.wood, { rz });
    k.ball(0.035, 0.05, 0.015, dx - Math.sin((rz * Math.PI) / 180) * 0.22, y + 0.31, 0, C.wood, 0);
  }
}

export function chair(k: Kit, color = C.wood) {
  k.box(0.42, 0.04, 0.42, 0, 0.43, 0, color);
  for (const sx of [-1, 1]) {
    k.box(0.04, 0.43, 0.04, sx * 0.18, 0, 0.18, shade(color, 0.85));
    k.box(0.04, 0.92, 0.04, sx * 0.18, 0, -0.18, shade(color, 0.85));
  }
  k.box(0.4, 0.14, 0.03, 0, 0.74, -0.18, color);
  k.box(0.4, 0.06, 0.03, 0, 0.58, -0.18, color);
}

export function diningTable(k: Kit, w = 1.6, d = 0.9) {
  k.box(w, 0.05, d, 0, 0.71, 0, C.woodLight);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.07, 0.71, 0.07, sx * (w / 2 - 0.09), 0, sz * (d / 2 - 0.09), C.wood);
  k.box(w * 0.7, 0.008, d * 0.34, 0, 0.762, 0, '#e8b4a0');
  // 水果盤
  k.cyl(0.17, 0.1, 0.06, 0, 0.765, 0, C.white, 8);
  k.ball(0.055, 0.055, 0.055, -0.05, 0.85, 0.02, C.red, 0);
  k.ball(0.055, 0.055, 0.055, 0.055, 0.85, -0.03, C.yellow, 0);
  k.ball(0.05, 0.05, 0.05, 0.01, 0.86, 0.06, '#f29a3e', 0);
  for (const sx of [-1, 1]) {
    k.at(sx * w * 0.24, -d / 2 - 0.2, 0, () => chair(k));
    k.at(sx * w * 0.24, d / 2 + 0.2, 180, () => chair(k));
  }
  k.block(w, d + 0.84, 0, 0, 0.76);
}

export function trashBin(k: Kit, color = '#8fa8b8') {
  k.cyl(0.17, 0.14, 0.42, 0, 0, 0, color, 7);
  k.cyl(0.18, 0.18, 0.04, 0, 0.42, 0, shade(color, 0.8), 7);
  k.block(0.36, 0.36, 0, 0, 0.5);
}

// ── 浴室 ────────────────────────────────────────────────

/** 馬桶，水箱在 -z，坐上去面向 +z。坐墊高度 0.42。 */
/** 小板凳：狗踩上去才搆得到爐台。 */
export function stepStool(k: Kit, color = C.woodLight) {
  k.box(0.6, 0.05, 0.48, 0, 0.25, 0, color);
  for (const sx of [-1, 1]) {
    k.box(0.05, 0.25, 0.44, sx * 0.25, 0, 0, shade(color, 0.86));
  }
  k.box(0.5, 0.04, 0.05, 0, 0.1, 0, shade(color, 0.8));
  k.block(0.6, 0.48, 0, 0, 0.3);
}

export function toilet(k: Kit, color = C.purple) {
  k.cyl(0.24, 0.17, 0.2, 0, 0, 0.05, shade(color, 0.9), 8);
  k.cyl(0.29, 0.24, 0.18, 0, 0.2, 0.05, color, 8);
  k.cyl(0.3, 0.3, 0.04, 0, 0.38, 0.05, shade(color, 1.1), 8);
  k.box(0.56, 0.5, 0.22, 0, 0.36, -0.31, color);
  k.box(0.6, 0.05, 0.26, 0, 0.86, -0.31, shade(color, 1.1));
  k.box(0.08, 0.03, 0.04, 0.16, 0.92, -0.31, C.steel);
  k.block(0.62, 0.62, 0, 0.05, 0.42);
  k.block(0.6, 0.26, 0, -0.31, 0.92);
}

export function bathMat(k: Kit, color = '#4f86c6') {
  k.cyl(0.42, 0.44, 0.03, 0, 0.005, 0, color, 8, { j: 0.1 });
}

/** 浴缸，裡面有泡泡和小鴨。長邊沿著 x。 */
export function bathtub(k: Kit) {
  k.box(1.7, 0.5, 0.8, 0, 0.04, 0, C.white);
  k.box(1.76, 0.05, 0.86, 0, 0.54, 0, shade(C.white, 0.96));
  k.box(1.5, 0.02, 0.6, 0, 0.585, 0, '#bfe6f5', { j: 0.03 });
  const rnd = seeded(77);
  for (let i = 0; i < 9; i++) {
    const r = 0.07 + rnd() * 0.07;
    k.ball(r, r * 0.8, r, -0.6 + rnd() * 1.1, 0.61, -0.2 + rnd() * 0.4, C.white, 0, { j: 0.03 });
  }
  // 小鴨
  k.ball(0.07, 0.055, 0.09, 0.5, 0.64, 0.1, C.yellow, 0);
  k.ball(0.045, 0.045, 0.045, 0.5, 0.71, 0.15, C.yellow, 0);
  k.box(0.03, 0.015, 0.04, 0.5, 0.7, 0.2, '#f29a3e');
  // 水龍頭
  k.cyl(0.02, 0.02, 0.2, -0.78, 0.59, 0, C.steel, 5);
  k.box(0.14, 0.03, 0.03, -0.72, 0.78, 0, C.steel);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.ball(0.05, 0.05, 0.05, sx * 0.75, 0.03, sz * 0.32, C.steel, 0);
  k.block(1.76, 0.86, 0, 0, 0.7);
}

/** 洗手台和鏡子。背面貼牆。 */
export function vanity(k: Kit) {
  k.box(0.8, 0.76, 0.46, 0, 0.06, 0, '#e8d5b8');
  k.box(0.84, 0.05, 0.5, 0, 0.82, 0, C.white);
  for (const sx of [-1, 1]) {
    k.box(0.34, 0.6, 0.02, sx * 0.19, 0.12, 0.235, shade('#e8d5b8', 1.08));
    k.ball(0.022, 0.022, 0.022, sx * 0.05, 0.46, 0.255, C.woodDark, 0);
  }
  k.cyl(0.17, 0.13, 0.05, 0, 0.865, 0.02, shade(C.white, 0.9), 8);
  k.cyl(0.016, 0.016, 0.16, 0, 0.87, -0.17, C.steel, 5);
  k.box(0.025, 0.025, 0.12, 0, 1.02, -0.12, C.steel);
  // 鏡子
  k.box(0.66, 0.8, 0.03, 0, 1.15, -0.215, C.wood);
  k.box(0.58, 0.72, 0.01, 0, 1.19, -0.198, '#cfeaf5', { j: 0.03 });
  // 牙刷杯
  k.cyl(0.035, 0.03, 0.08, 0.28, 0.87, 0.05, C.teal, 6);
  k.box(0.012, 0.14, 0.012, 0.28, 0.9, 0.05, C.red, { rz: -12 });
  k.block(0.84, 0.5, 0, 0, 0.9);
}

/** 淋浴間的地板、蓮蓬頭和牆上的磁磚。角落在 (-x, -z)。 */
export function shower(k: Kit, w = 1.0, d = 0.82) {
  k.box(w, 0.05, d, 0, 0, 0, '#dfe7ea');
  k.cyl(0.03, 0.03, 0.006, 0, 0.05, 0, C.steel, 6);
  k.box(0.03, 1.5, 0.03, -w / 2 + 0.2, 0.4, -d / 2 + 0.04, C.steel);
  k.box(0.03, 0.03, 0.22, -w / 2 + 0.2, 1.88, -d / 2 + 0.14, C.steel);
  k.cyl(0.07, 0.03, 0.04, -w / 2 + 0.2, 1.84, -d / 2 + 0.25, C.steel, 6);
  // 洗髮精
  k.cyl(0.035, 0.035, 0.14, w / 2 - 0.12, 0.05, -d / 2 + 0.1, C.pink, 6);
  k.cyl(0.03, 0.03, 0.11, w / 2 - 0.22, 0.05, -d / 2 + 0.09, C.teal, 6);
}

/** 毛巾環和黃毛巾，牆面是 z = 0。 */
export function towelRing(k: Kit, y = 1.2, color = C.yellow) {
  k.cyl(0.07, 0.07, 0.015, 0, y, 0.03, C.steel, 8, { rx: 90 });
  k.box(0.2, 0.34, 0.03, 0, y - 0.36, 0.045, color, { j: 0.08 });
  k.box(0.2, 0.05, 0.04, 0, y - 0.05, 0.045, shade(color, 0.9));
}

export function toiletPaper(k: Kit, y = 0.7) {
  k.box(0.04, 0.04, 0.1, 0, y, 0.05, C.wood);
  k.cyl(0.055, 0.055, 0.11, 0, y - 0.035, 0.1, C.white, 8, { rz: 90 });
  k.box(0.1, 0.1, 0.008, 0, y - 0.13, 0.15, C.white);
}

// ── 臥室、書房 ───────────────────────────────────────────

/** 床。床頭在 -z。床墊頂面高度 0.5。 */
export function bed(k: Kit, w = 1.8, len = 2.1, blanket = '#8fb6dc') {
  k.box(w + 0.12, 0.22, len + 0.1, 0, 0.08, 0, C.wood);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.09, 0.08, 0.09, sx * (w / 2 - 0.02), 0, sz * (len / 2 - 0.03), C.woodDark);
  k.box(w, 0.2, len, 0, 0.3, 0, C.white, { j: 0.03 });
  k.box(w + 0.04, 0.05, len * 0.58, 0, 0.47, len * 0.21, blanket, { j: 0.07 });
  k.box(w + 0.05, 0.3, 0.03, 0, 0.2, len / 2 + 0.01, shade(blanket, 0.92), { j: 0.06 });
  k.box(w + 0.04, 0.06, 0.2, 0, 0.475, -len * 0.09, shade(blanket, 1.15));
  const n = w > 1.3 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : (i - 0.5) * w * 0.5;
    k.box(w / n - 0.2, 0.11, 0.4, x, 0.5, -len / 2 + 0.3, '#fff3e0', { rx: -6, j: 0.05 });
  }
  k.box(w + 0.16, 1.05, 0.08, 0, 0, -len / 2 - 0.05, C.wood);
  k.box(w - 0.1, 0.5, 0.02, 0, 0.48, -len / 2 - 0.005, C.woodLight);
  k.block(w + 0.12, len + 0.1, 0, 0, 0.5);
  k.block(w + 0.16, 0.1, 0, -len / 2 - 0.05, 1.05);
}

export function nightstand(k: Kit, lamp = true) {
  k.box(0.46, 0.5, 0.4, 0, 0.04, 0, C.wood);
  k.box(0.5, 0.04, 0.44, 0, 0.54, 0, C.woodLight);
  k.box(0.38, 0.17, 0.02, 0, 0.32, 0.205, shade(C.wood, 1.12));
  k.box(0.38, 0.17, 0.02, 0, 0.1, 0.205, shade(C.wood, 1.12));
  for (const y of [0.4, 0.18]) k.ball(0.022, 0.022, 0.022, 0, y, 0.225, C.woodDark, 0);
  if (lamp) tableLamp(k, 0.58);
  k.block(0.5, 0.44, 0, 0, 0.95);
}

export function wardrobe(k: Kit, w = 1.6) {
  k.box(w, 1.95, 0.6, 0, 0.05, 0, C.wood);
  k.box(w + 0.06, 0.05, 0.64, 0, 2.0, 0, C.woodLight);
  for (const sx of [-1, 1]) {
    k.box(w / 2 - 0.06, 1.75, 0.02, sx * (w / 4), 0.15, 0.305, shade(C.wood, 1.1));
    k.box(0.03, 0.2, 0.03, sx * 0.06, 0.95, 0.325, C.steel);
  }
  k.block(w + 0.06, 0.64, 0, 0, 2.05);
}

/** 衣櫥凹間裡的掛衣桿和衣服（躲貓貓的狗躲在簾子後面）。牆面是 z = 0，往 +z 凸出。 */
export function closetRail(k: Kit, w = 1.0) {
  k.box(w, 0.03, 0.03, 0, 1.6, 0.16, C.steel);
  const cols = ['#e58f6b', '#5b8fc7', '#f2c230', '#6fae8c'];
  cols.forEach((c, i) => {
    const x = -w / 2 + 0.16 + i * ((w - 0.32) / (cols.length - 1));
    k.box(0.05, 0.4 + (i % 2) * 0.1, 0.26, x, 1.18 - (i % 2) * 0.1, 0.16, c, { j: 0.08 });
  });
  k.box(w, 0.04, 0.4, 0, 1.78, 0.2, C.woodLight);
  k.box(0.3, 0.2, 0.3, -w / 2 + 0.22, 1.82, 0.2, '#c79a6a');
}

export function dresser(k: Kit, w = 1.1) {
  k.box(w, 0.74, 0.45, 0, 0.06, 0, C.wood);
  k.box(w + 0.04, 0.04, 0.49, 0, 0.8, 0, C.woodLight);
  for (let r = 0; r < 3; r++) {
    k.box(w - 0.1, 0.19, 0.02, 0, 0.12 + r * 0.23, 0.23, shade(C.wood, 1.12));
    for (const sx of [-1, 1]) k.ball(0.022, 0.022, 0.022, sx * w * 0.25, 0.215 + r * 0.23, 0.25, C.woodDark, 0);
  }
  k.block(w + 0.04, 0.49, 0, 0, 0.9);
}

/** 書桌、椅子、電腦。背面貼牆，椅子在 +z。 */
export function desk(k: Kit, w = 1.4) {
  k.box(w, 0.05, 0.62, 0, 0.7, 0, C.woodLight);
  k.box(0.4, 0.66, 0.56, w / 2 - 0.22, 0.04, 0, C.wood);
  for (let r = 0; r < 3; r++) k.box(0.34, 0.18, 0.02, w / 2 - 0.22, 0.1 + r * 0.2, 0.285, shade(C.wood, 1.12));
  k.box(0.05, 0.7, 0.56, -w / 2 + 0.04, 0, 0, C.wood);
  // 螢幕、鍵盤、檯燈、筆筒
  k.box(0.2, 0.02, 0.14, -0.1, 0.75, -0.12, C.dark);
  k.box(0.04, 0.1, 0.03, -0.1, 0.77, -0.14, C.dark);
  k.box(0.56, 0.34, 0.03, -0.1, 0.86, -0.13, C.dark);
  k.box(0.5, 0.28, 0.005, -0.1, 0.89, -0.112, '#9fd0ea', { j: 0.03 });
  k.box(0.36, 0.015, 0.12, -0.1, 0.75, 0.12, '#dcdce4');
  k.at(w / 2 - 0.2, -0.1, 0, () => tableLamp(k, 0.75, '#9fd9c8'));
  k.cyl(0.04, 0.035, 0.09, -w / 2 + 0.16, 0.75, -0.16, C.red, 6);
  k.box(0.01, 0.13, 0.01, -w / 2 + 0.16, 0.78, -0.16, C.yellow, { rz: 10 });
  k.block(w, 0.62, 0, 0, 0.76);
  // 椅子
  k.at(-0.1, 0.62, 180, () => {
    k.cyl(0.24, 0.24, 0.03, 0, 0, 0, C.dark, 5);
    k.cyl(0.03, 0.03, 0.38, 0, 0.03, 0, C.steel, 5);
    k.box(0.44, 0.08, 0.42, 0, 0.41, 0, C.teal, { j: 0.07 });
    k.box(0.4, 0.42, 0.07, 0, 0.56, -0.2, C.teal, { rx: -6, j: 0.07 });
    k.block(0.46, 0.46, 0, 0, 0.9);
  });
}

export function globe(k: Kit, y: number) {
  k.cyl(0.07, 0.08, 0.02, 0, y, 0, C.woodDark, 6);
  k.cyl(0.012, 0.012, 0.08, 0, y + 0.02, 0, C.woodDark, 4);
  k.ball(0.1, 0.1, 0.1, 0, y + 0.19, 0, (c) => (Math.sin(c.x * 40) + Math.cos(c.z * 33 + c.y * 20) > 0.3 ? C.leaf : '#5b9fd6'), 1);
}

/** 玩具箱，蓋子開著，裡面有球和積木。 */
export function toyChest(k: Kit) {
  k.box(0.8, 0.4, 0.45, 0, 0, 0, C.red);
  k.box(0.72, 0.02, 0.38, 0, 0.36, 0, shade(C.red, 0.6));
  k.box(0.8, 0.05, 0.45, 0, 0.42, -0.2, shade(C.red, 1.1), { rx: -70 });
  k.ball(0.11, 0.11, 0.11, -0.2, 0.44, 0.02, C.yellow, 1);
  k.ball(0.09, 0.09, 0.09, 0.05, 0.43, -0.04, C.drawer, 1);
  k.box(0.12, 0.12, 0.12, 0.24, 0.38, 0.04, C.cabinet, { ry: 20 });
  k.block(0.8, 0.5, 0, 0, 0.7);
}

export function blocks(k: Kit) {
  const cols = [C.red, C.yellow, C.drawer, C.cabinet, C.purple];
  const at: [number, number, number, number][] = [
    [0, 0, 0, 10],
    [0.17, 0, 0.03, -15],
    [0.08, 0.13, 0.01, 30],
    [-0.25, 0, 0.2, 45],
    [0.4, 0, -0.2, 5],
  ];
  at.forEach(([x, y, z, ry], i) => k.box(0.13, 0.13, 0.13, x, y, z, cols[i], { ry }));
}

export function ball(k: Kit, r: number, color: string, stripe = C.white) {
  k.ball(r, r, r, 0, r, 0, (_c, n) => (Math.abs(n.y) < 0.35 ? stripe : color), 1, { j: 0.05 });
}

export function bone(k: Kit, y = 0.035) {
  k.box(0.2, 0.05, 0.05, 0, y - 0.025, 0, C.white);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.ball(0.04, 0.04, 0.04, sx * 0.1, y, sz * 0.03, C.white, 0);
}

export function foodBowl(k: Kit, color = C.red) {
  k.cyl(0.11, 0.15, 0.08, 0, 0, 0, color, 8);
  k.cyl(0.09, 0.09, 0.01, 0, 0.075, 0, '#8a5a34', 8);
}

// ── 院子 ────────────────────────────────────────────────

export function tree(k: Kit, h = 4.2, r = 1.7, seed = 1, solid = true) {
  const rnd = seeded(seed * 3571);
  const th = h * 0.5;
  k.cyl(0.16, 0.26, th, 0, 0, 0, '#8a5f3c', 6, { j: 0.08 });
  k.cyl(0.07, 0.1, 0.9, 0.25, th * 0.62, 0, '#8a5f3c', 5, { rz: -48 });
  const greens = [C.leaf, C.leafLight, C.leafDark, '#6dbb4f'];
  const blobs: [number, number, number, number][] = [
    [0, h * 0.72, 0, r],
    [r * 0.55, h * 0.62, r * 0.2, r * 0.68],
    [-r * 0.5, h * 0.66, -r * 0.25, r * 0.72],
    [r * 0.1, h * 0.92, -r * 0.1, r * 0.66],
    [-r * 0.1, h * 0.6, r * 0.55, r * 0.6],
  ];
  blobs.forEach(([x, y, z, rr], i) => {
    k.ball(rr, rr * 0.82, rr, x, y, z, greens[i % greens.length], 1, { ry: rnd() * 90, rx: rnd() * 40, j: 0.16 });
  });
  if (solid) k.block(0.5, 0.5, 0, 0, 3);
}

export function bush(k: Kit, r = 0.6, seed = 1, flowers = false) {
  const rnd = seeded(seed * 1291);
  const greens = [C.leaf, C.leafDark, '#6dbb4f'];
  const n = 3;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd();
    const rr = r * (0.62 + rnd() * 0.3);
    k.ball(rr, rr * 0.85, rr, Math.sin(a) * r * 0.42, rr * 0.7, Math.cos(a) * r * 0.42, greens[i % 3], 1, { ry: rnd() * 90, j: 0.15 });
  }
  if (flowers) {
    for (let i = 0; i < 6; i++) {
      const a = rnd() * Math.PI * 2;
      const d = r * (0.3 + rnd() * 0.5);
      k.ball(0.06, 0.06, 0.06, Math.sin(a) * d, r * (0.9 + rnd() * 0.35), Math.cos(a) * d, [C.pink, C.white, C.yellow][i % 3], 0);
    }
  }
  k.block(r * 1.7, r * 1.7, 0, 0, r * 1.5);
}

/** 一叢花。 */
export function flowers(k: Kit, n = 5, color = C.yellow, seed = 1) {
  const rnd = seeded(seed * 613 + n);
  for (let i = 0; i < n; i++) {
    const x = (rnd() - 0.5) * 0.7;
    const z = (rnd() - 0.5) * 0.7;
    const h = 0.22 + rnd() * 0.22;
    k.box(0.018, h, 0.018, x, 0, z, C.leafDark);
    k.cyl(0.001, 0.05, 0.14, x + 0.04, 0.02, z, C.leaf, 4, { rz: -50 });
    k.ball(0.07, 0.035, 0.07, x, h + 0.01, z, color, 0, { j: 0.1 });
    k.ball(0.028, 0.028, 0.028, x, h + 0.035, z, '#f29a3e', 0);
  }
}

export function steppingStone(k: Kit, r = 0.36) {
  k.cyl(r * 0.9, r, 0.05, 0, 0, 0, C.stone, 6, { j: 0.1 });
}

/** 一段白色尖頭籬笆，沿著 x，從 -len/2 到 len/2。 */
export function picketFence(k: Kit, len: number, color = C.white) {
  const n = Math.round(len / 0.3);
  const step = len / n;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + step * (i + 0.5);
    k.box(0.16, 0.86, 0.035, x, 0.05, 0, color, { j: 0.05 });
    k.cyl(0.001, 0.113, 0.12, x, 0.91, 0, color, 4, { ry: 45, j: 0.05 });
  }
  k.box(len, 0.07, 0.03, 0, 0.3, -0.03, shade(color, 0.9));
  k.box(len, 0.07, 0.03, 0, 0.68, -0.03, shade(color, 0.9));
  const posts = Math.max(2, Math.round(len / 2.4) + 1);
  for (let i = 0; i < posts; i++) {
    const x = -len / 2 + (len / (posts - 1)) * i;
    k.box(0.1, 1.05, 0.1, x, 0, -0.05, shade(color, 0.94));
  }
}

/** 躺椅：木頭骨架加紫色帆布（概念圖那一張）。頭在 -z、腳在 +z，躺面高度 0.36。 */
export function lounge(k: Kit, color = C.purple) {
  const w = 0.72;
  for (const sx of [-1, 1]) {
    k.box(0.06, 0.06, 2.0, sx * (w / 2), 0.28, -0.05, C.wood);
    k.box(0.06, 0.3, 0.06, sx * (w / 2), 0, 0.8, C.woodDark);
    k.box(0.06, 0.3, 0.06, sx * (w / 2), 0, -0.2, C.woodDark);
    k.box(0.06, 0.34, 0.06, sx * (w / 2), 0, -0.95, C.woodDark);
    // 靠背的支架
    k.box(0.05, 0.05, 0.86, sx * (w / 2), 0.56, -0.98, C.wood, { rx: 52 });
    k.box(0.05, 0.56, 0.05, sx * (w / 2), 0.3, -1.22, C.woodDark, { rx: -12 });
  }
  k.box(w - 0.04, 0.03, 1.55, 0, 0.335, 0.18, color, { j: 0.08 });
  k.box(w - 0.04, 0.03, 0.9, 0, 0.61, -0.98, shade(color, 1.08), { rx: 52, j: 0.08 });
  k.box(w - 0.1, 0.1, 0.26, 0, 0.86, -1.2, C.cream, { rx: 52, j: 0.05 });
  k.block(w + 0.06, 2.1, 0, -0.1, 0.36);
}

export function parasol(k: Kit, color = '#f29a8a', h = 2.3) {
  k.cyl(0.2, 0.24, 0.08, 0, 0, 0, C.stone, 8);
  k.cyl(0.03, 0.03, h, 0, 0.08, 0, C.white, 5);
  k.cyl(0.05, 1.35, 0.42, 0, h - 0.3, 0, (_c, n) => (Math.floor(((Math.atan2(n.x, n.z) + Math.PI) / (Math.PI * 2)) * 8 + 0.5) % 2 ? color : C.white), 8, { j: 0.04 });
  k.ball(0.05, 0.05, 0.05, 0, h + 0.14, 0, color, 0);
  k.block(0.3, 0.3, 0, 0, 2.3);
}

/** 烤肉架。正面（站人的那一側）朝 +z。 */
export function bbq(k: Kit) {
  for (const [x, z] of [
    [-0.26, 0.18],
    [0.26, 0.18],
    [0, -0.24],
  ]) {
    k.box(0.04, 0.62, 0.04, x, 0, z, C.dark, { rx: z > 0 ? -8 : 10, rz: x * 30 });
  }
  k.cyl(0.36, 0.2, 0.24, 0, 0.6, 0, C.red, 8, { j: 0.06 });
  k.cyl(0.36, 0.36, 0.03, 0, 0.84, 0, C.dark, 8);
  k.cyl(0.32, 0.32, 0.01, 0, 0.872, 0, '#6a6a72', 8);
  // 香腸和玉米
  for (const x of [-0.14, -0.02, 0.1]) k.box(0.05, 0.045, 0.22, x, 0.88, 0.02, '#b5553c', { ry: 8, j: 0.1 });
  k.box(0.07, 0.06, 0.2, 0.22, 0.88, -0.04, C.yellow, { ry: -14, j: 0.1 });
  // 旁邊的小桌子
  k.box(0.5, 0.04, 0.4, 0.68, 0.74, 0, C.woodLight);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.04, 0.74, 0.04, 0.68 + sx * 0.2, 0, sz * 0.15, C.wood);
  k.cyl(0.05, 0.045, 0.16, 0.6, 0.78, 0.05, C.red, 6);
  k.cyl(0.05, 0.045, 0.16, 0.74, 0.78, -0.04, C.yellow, 6);
  k.block(0.74, 0.74, 0, 0, 0.9);
  k.block(0.5, 0.4, 0.68, 0, 0.78);
}

/** 院子的圓桌和兩張椅子。 */
export function patioSet(k: Kit) {
  k.cyl(0.6, 0.6, 0.05, 0, 0.7, 0, C.white, 10);
  k.cyl(0.05, 0.05, 0.7, 0, 0, 0, C.steel, 6);
  k.cyl(0.3, 0.34, 0.04, 0, 0, 0, C.steel, 8);
  k.cyl(0.06, 0.05, 0.13, 0.2, 0.75, 0.1, C.drawer, 6);
  k.cyl(0.06, 0.05, 0.13, -0.15, 0.75, -0.2, C.pink, 6);
  k.at(0, 0, 0, () => parasol(k, '#f2c230', 2.4));
  k.at(-0.95, 0.1, 80, () => chair(k, C.white));
  k.at(0.9, -0.3, -100, () => chair(k, C.white));
  k.block(1.2, 1.2, 0, 0, 0.76);
  k.block(0.44, 0.44, -0.95, 0.1, 0.9);
  k.block(0.44, 0.44, 0.9, -0.3, 0.9);
}

/** 狗屋。門朝 +z。 */
export function kennel(k: Kit) {
  const wall = C.red;
  k.box(1.3, 0.06, 1.3, 0, 0, 0, C.woodDark);
  k.box(1.2, 0.8, 0.06, 0, 0.06, -0.57, wall);
  for (const sx of [-1, 1]) {
    k.box(0.06, 0.8, 1.2, sx * 0.57, 0.06, 0, wall);
    k.box(0.33, 0.8, 0.06, sx * 0.435, 0.06, 0.57, wall);
  }
  k.box(0.54, 0.2, 0.06, 0, 0.66, 0.57, wall);
  k.box(0.52, 0.6, 0.02, 0, 0.06, 0.5, '#3a2a22');
  // 屋頂
  for (const sx of [-1, 1]) k.box(0.9, 0.06, 1.5, sx * 0.34, 1.02, 0, C.drawer, { rz: sx * -34, j: 0.08 });
  for (const sz of [-1, 1]) {
    k.geo(GABLE, 0, 0.86, sz * 0.57, wall, [1.2, 0.46, 0.06]);
  }
  // 名牌和骨頭
  k.box(0.4, 0.14, 0.02, 0, 0.92, 0.61, C.cream);
  k.at(0, 0.63, 0, () => bone(k, 1.0));
  k.block(1.3, 1.3, 0, 0, 1.3);
}

/** 三角形的山牆（寬 1、高 1、厚 1，底邊在 y = 0）。 */
const GABLE = (() => {
  const s = new THREE.Shape();
  s.moveTo(-0.5, 0);
  s.lineTo(0.5, 0);
  s.lineTo(0, 1);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  return g;
})();

export function gable(k: Kit, w: number, h: number, t: number, x: number, y: number, z: number, color: string, ry = 0) {
  k.geo(GABLE, x, y, z, color, [w, h, t], { ry });
}

export function bench(k: Kit, w = 1.5) {
  for (const z of [-0.14, 0, 0.14]) k.box(w, 0.04, 0.12, 0, 0.41, z, C.woodLight);
  for (const y of [0.62, 0.8]) k.box(w, 0.12, 0.035, 0, y, -0.24, C.woodLight);
  for (const sx of [-1, 1]) {
    k.box(0.06, 0.41, 0.4, sx * (w / 2 - 0.1), 0, 0, C.woodDark);
    k.box(0.06, 0.95, 0.06, sx * (w / 2 - 0.1), 0, -0.24, C.woodDark);
  }
  k.block(w, 0.44, 0, 0, 0.45);
  k.block(w, 0.1, 0, -0.26, 0.95);
}

/** 曬衣架：兩根柱子、一條繩子，上面掛衣服。沿著 x，躲貓貓的床單掛在 gapFrom–gapTo 之間（另外放）。 */
export function clothesline(k: Kit, len: number, gapFrom: number, gapTo: number, lineY = 1.46) {
  for (const sx of [-1, 1]) {
    k.box(0.07, lineY + 0.12, 0.07, sx * (len / 2), 0, 0, C.wood);
    k.box(0.07, 0.07, 0.6, sx * (len / 2), lineY + 0.05, 0, C.wood);
    k.block(0.14, 0.14, sx * (len / 2), 0, 1.6);
  }
  k.box(len, 0.012, 0.012, 0, lineY, 0, C.white);
  const items: [number, string, number, number][] = [
    [0.12, '#e2574c', 0.34, 0.4],
    [0.3, C.drawer, 0.3, 0.52],
    [0.5, C.yellow, 0.14, 0.26],
    [0.58, C.yellow, 0.14, 0.26],
    [0.74, '#6fae8c', 0.36, 0.44],
    [0.9, C.pink, 0.26, 0.34],
  ];
  for (const [t, color, w, h] of items) {
    const x = -len / 2 + len * t;
    if (x + w / 2 > gapFrom && x - w / 2 < gapTo) continue;
    k.box(w, h, 0.02, x, lineY - h, 0, color, { j: 0.08 });
    for (const sx of [-1, 1]) k.box(0.02, 0.05, 0.03, x + sx * w * 0.3, lineY - 0.02, 0, C.wood);
  }
}

export function sandbox(k: Kit, w = 2.2) {
  k.plane(w - 0.1, w - 0.1, 0, 0.08, 0, C.sand, { j: 0.06 });
  for (const s of [-1, 1]) {
    k.box(w, 0.16, 0.12, 0, 0, s * (w / 2 - 0.06), C.woodLight);
    k.box(0.12, 0.16, w, s * (w / 2 - 0.06), 0, 0, C.woodLight);
  }
  k.cyl(0.001, 0.3, 0.28, -0.45, 0.08, -0.4, shade(C.sand, 0.92), 6);
  k.cyl(0.13, 0.1, 0.2, 0.5, 0.08, -0.3, C.red, 7);
  k.box(0.03, 0.03, 0.3, 0.3, 0.1, 0.45, C.drawer, { ry: 30, rx: -14 });
  k.box(0.1, 0.02, 0.12, 0.38, 0.09, 0.56, C.drawer, { ry: 30 });
}

export function mailbox(k: Kit) {
  k.box(0.08, 1.0, 0.08, 0, 0, 0, C.wood);
  k.box(0.26, 0.22, 0.44, 0, 1.0, 0, C.red);
  k.cyl(0.13, 0.13, 0.44, 0, 1.22, 0, C.red, 6, { rx: 90 });
  k.box(0.02, 0.16, 0.1, 0.14, 1.12, 0.1, C.yellow);
  k.block(0.3, 0.46, 0, 0, 1.3);
}

/** 小倉庫。門朝 +z。 */
export function shed(k: Kit, w = 2.4, d = 2.0) {
  const wall = '#8fb6a8';
  k.box(w, 1.9, d, 0, 0, 0, wall, { j: 0.06 });
  k.box(0.8, 1.6, 0.04, -0.3, 0, d / 2 + 0.01, C.wood);
  k.ball(0.04, 0.04, 0.04, -0.02, 0.8, d / 2 + 0.05, C.yellow, 0);
  k.box(0.5, 0.5, 0.04, 0.72, 1.0, d / 2 + 0.01, C.glass);
  k.box(0.56, 0.05, 0.06, 0.72, 0.97, d / 2 + 0.02, C.white);
  for (const sx of [-1, 1]) k.box(w * 0.62, 0.07, d + 0.4, sx * w * 0.265, 2.14, 0, '#c96f4a', { rz: sx * -27, j: 0.08 });
  for (const sz of [-1, 1]) gable(k, w, 0.62, 0.06, 0, 1.9, sz * (d / 2 - 0.03), wall);
  k.block(w, d, 0, 0, 2.4);
}

export function vegPatch(k: Kit, w: number, d: number) {
  k.box(w, 0.1, d, 0, 0, 0, C.soil, { j: 0.1 });
  for (const s of [-1, 1]) {
    k.box(w + 0.1, 0.16, 0.07, 0, 0, s * (d / 2), C.woodLight);
    k.box(0.07, 0.16, d + 0.1, s * (w / 2), 0, 0, C.woodLight);
  }
  const rows = Math.max(1, Math.round(w / 0.55));
  const per = Math.max(2, Math.round(d / 0.5));
  for (let r = 0; r < rows; r++) {
    const x = -w / 2 + (w / rows) * (r + 0.5);
    for (let i = 0; i < per; i++) {
      const z = -d / 2 + (d / per) * (i + 0.5);
      if (r % 2 === 0) {
        // 紅蘿蔔
        k.cyl(0.035, 0.02, 0.06, x, 0.09, z, '#f29a3e', 5);
        for (const a of [0, 120, 240]) k.cyl(0.001, 0.03, 0.2, x, 0.14, z, C.leaf, 4, { ry: a, rx: 24, j: 0.12 });
      } else {
        // 高麗菜
        k.ball(0.14, 0.11, 0.14, x, 0.18, z, C.leafLight, 1, { j: 0.14, ry: i * 40 });
      }
    }
  }
}

export function wateringCan(k: Kit) {
  k.cyl(0.11, 0.12, 0.2, 0, 0, 0, '#5b9fd6', 7);
  k.box(0.03, 0.03, 0.24, 0, 0.12, 0.2, '#5b9fd6', { rx: -35 });
  k.box(0.02, 0.16, 0.02, 0, 0.06, -0.15, '#5b9fd6');
}

/** 游泳圈。 */
export function floatRing(k: Kit, y: number, color = C.pink) {
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    k.ball(0.14, 0.11, 0.14, Math.sin(a) * 0.36, y, Math.cos(a) * 0.36, i % 2 ? color : C.white, 0, { j: 0.05 });
  }
}

/** 天上的雲。 */
export function cloud(k: Kit, s = 1, seed = 1) {
  const rnd = seeded(seed * 409);
  for (let i = 0; i < 4; i++) {
    const r = s * (1.6 + rnd() * 1.4);
    k.ball(r * 1.3, r * 0.62, r, (i - 1.5) * s * 1.9, rnd() * s * 0.5, (rnd() - 0.5) * s * 1.2, '#ffffff', 1, { j: 0.03 });
  }
}
