/**
 * 狗的尋路：把地圖切成小格子，標出走得過的格子，再用廣度優先找路。
 *
 * 房子有牆有門，狗如果只會朝目標直直走，就會一直撞牆。地圖只有 30 m 見方，格子 0.25 m，
 * 一共一萬多格，每次找路都不到一毫秒。
 */

export interface NavBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Waypoint {
  x: number;
  z: number;
}

const CELL = 0.25;
/** 八個方向：先直的再斜的，路會比較直。 */
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export class Nav {
  readonly n: number;
  private half: number;
  private open: Uint8Array;
  /** 上一次 flood 的結果：每一格離起點幾步（-1 = 到不了）。 */
  private steps: Int32Array;
  private from: Int32Array;
  private queue: Int32Array;
  private boxes: NavBox[];

  /**
   * boxes：會擋住狗的碰撞盒。radius：狗的半徑，盒子會往外長這麼多。
   * half：地圖半邊長（狗能走到的最遠處）。
   */
  constructor(boxes: NavBox[], radius: number, half: number) {
    this.half = half;
    this.boxes = boxes;
    this.n = Math.ceil((half * 2) / CELL);
    const n = this.n;
    this.open = new Uint8Array(n * n).fill(1);
    this.steps = new Int32Array(n * n);
    this.from = new Int32Array(n * n);
    this.queue = new Int32Array(n * n);
    for (const b of boxes) {
      const i0 = Math.max(0, Math.floor((b.minX - radius + half) / CELL - 0.5 + 1e-6) + 1);
      const i1 = Math.min(n - 1, Math.ceil((b.maxX + radius + half) / CELL - 0.5 - 1e-6) - 1);
      const j0 = Math.max(0, Math.floor((b.minZ - radius + half) / CELL - 0.5 + 1e-6) + 1);
      const j1 = Math.min(n - 1, Math.ceil((b.maxZ + radius + half) / CELL - 0.5 - 1e-6) - 1);
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) this.open[j * n + i] = 0;
      }
    }
  }

  private col(v: number) {
    return Math.max(0, Math.min(this.n - 1, Math.floor((v + this.half) / CELL)));
  }

  private center(i: number) {
    return (i + 0.5) * CELL - this.half;
  }

  /** (x, z) 這一格走不走得過。 */
  walkable(x: number, z: number) {
    if (Math.abs(x) >= this.half || Math.abs(z) >= this.half) return false;
    return this.open[this.col(z) * this.n + this.col(x)] === 1;
  }

  /** 從 (ax, az) 直直走到 (bx, bz) 會不會穿過牆或家具（起點所在的那個盒子不算）。 */
  private crosses(ax: number, az: number, bx: number, bz: number) {
    const dx = bx - ax;
    const dz = bz - az;
    for (const b of this.boxes) {
      if (ax > b.minX && ax < b.maxX && az > b.minZ && az < b.maxZ) continue;
      let t0 = 0;
      let t1 = 1;
      let hit = true;
      for (const [p, lo, hi, d] of [
        [ax, b.minX, b.maxX, dx],
        [az, b.minZ, b.maxZ, dz],
      ]) {
        if (Math.abs(d) < 1e-9) {
          if (p < lo || p > hi) hit = false;
        } else {
          const u = (lo - p) / d;
          const v = (hi - p) / d;
          t0 = Math.max(t0, Math.min(u, v));
          t1 = Math.min(t1, Math.max(u, v));
        }
      }
      if (hit && t0 <= t1) return true;
    }
    return false;
  }

  /**
   * 離 (x, z) 最近、走得過的格子（找不到回傳 -1）。
   * direct：只要直直走得到的格子——貼著牆的狗，最近的空格可能在牆的另一邊。
   */
  private nearest(x: number, z: number, direct = false): number {
    const n = this.n;
    const ci = this.col(x);
    const cj = this.col(z);
    if (this.open[cj * n + ci]) return cj * n + ci;
    let best = -1;
    let bestD = Infinity;
    for (let r = 1; r <= 12 && best < 0; r++) {
      for (let j = cj - r; j <= cj + r; j++) {
        for (let i = ci - r; i <= ci + r; i++) {
          if (i < 0 || j < 0 || i >= n || j >= n) continue;
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
          if (!this.open[j * n + i]) continue;
          const d = Math.hypot(this.center(i) - x, this.center(j) - z);
          if (d >= bestD) continue;
          if (direct && this.crosses(x, z, this.center(i), this.center(j))) continue;
          bestD = d;
          best = j * n + i;
        }
      }
    }
    // 真的被包住了：退而求其次
    return best < 0 && direct ? this.nearest(x, z) : best;
  }

  /** 從 (x, z) 往外淹：算出每一格離這裡幾步。goal 給了就找到那格為止。 */
  private flood(x: number, z: number, goal = -1) {
    const n = this.n;
    this.steps.fill(-1);
    const start = this.nearest(x, z, true);
    if (start < 0) return -1;
    let head = 0;
    let tail = 0;
    this.queue[tail++] = start;
    this.steps[start] = 0;
    this.from[start] = -1;
    while (head < tail) {
      const c = this.queue[head++];
      if (c === goal) break;
      const ci = c % n;
      const cj = (c - ci) / n;
      for (let k = 0; k < 8; k++) {
        const i = ci + DIRS[k][0];
        const j = cj + DIRS[k][1];
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const t = j * n + i;
        if (!this.open[t] || this.steps[t] >= 0) continue;
        // 斜著走不能切過牆角
        if (k >= 4 && (!this.open[cj * n + i] || !this.open[j * n + ci])) continue;
        this.steps[t] = this.steps[c] + 1;
        this.from[t] = c;
        this.queue[tail++] = t;
      }
    }
    return start;
  }

  /** 兩點之間能不能直直走過去。 */
  private clear(ax: number, az: number, bx: number, bz: number) {
    const d = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(d / (CELL * 0.45)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      if (!this.walkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }

  /**
   * 從 a 走到 b 的路（一串轉彎的點，不含起點）。b 走不到時，走到離 b 最近、到得了的地方。
   * 完全沒路（起點被包住）回傳空陣列。
   */
  path(ax: number, az: number, bx: number, bz: number): Waypoint[] {
    const n = this.n;
    let goal = this.nearest(bx, bz, true);
    if (goal < 0) return [];
    const start = this.flood(ax, az, goal);
    if (start < 0) return [];
    if (this.steps[goal] < 0) {
      // 目標那一區到不了：改去到得了的格子裡離目標最近的
      let bestD = Infinity;
      for (let c = 0; c < n * n; c++) {
        if (this.steps[c] < 0) continue;
        const d = Math.hypot(this.center(c % n) - bx, this.center(Math.floor(c / n)) - bz);
        if (d < bestD) {
          bestD = d;
          goal = c;
        }
      }
    }
    const cells: Waypoint[] = [];
    for (let c = goal; c >= 0 && c !== start; c = this.from[c]) cells.push({ x: this.center(c % n), z: this.center(Math.floor(c / n)) });
    cells.reverse();
    // 目標本身走得到就用目標的確切位置
    if (cells.length && this.walkable(bx, bz) && this.col(bx) + this.col(bz) * n === goal) cells[cells.length - 1] = { x: bx, z: bz };
    // 拉直：能直直走到的點就跳過中間的
    const out: Waypoint[] = [];
    let px = ax;
    let pz = az;
    let i = 0;
    while (i < cells.length) {
      let far = i;
      for (let j = Math.min(cells.length - 1, i + 60); j > i; j--) {
        if (this.clear(px, pz, cells[j].x, cells[j].z)) {
          far = j;
          break;
        }
      }
      out.push(cells[far]);
      px = cells[far].x;
      pz = cells[far].z;
      i = far + 1;
    }
    return out;
  }

  /**
   * 從 (x, z) 到很多個點各要走多遠（公尺，到不了是 Infinity）。挑躲藏點用。
   */
  distances(x: number, z: number, points: Waypoint[]): number[] {
    this.flood(x, z);
    return points.map((p) => {
      const c = this.nearest(p.x, p.z, true);
      return c >= 0 && this.steps[c] >= 0 ? this.steps[c] * CELL * 1.12 : Infinity;
    });
  }
}
