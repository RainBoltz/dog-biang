import * as THREE from 'three';
import { buildHouse, type House } from './house';
import { Nav } from './nav';

/** 軸對齊的碰撞盒，從地板到高度 h。 */
export interface Collider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  h: number;
  /** 只擋路，不擋視線和喊聲（游泳池）。 */
  pass?: boolean;
  /** 只擋視線和喊聲，不擋路（躲貓貓的簾子）。 */
  veil?: boolean;
  /** 從地板到天花板的牆。隔著牆的狗不用畫。 */
  wall?: boolean;
}

/** 狗可以踩上去的平面（床墊、沙發坐墊、茶几、馬桶蓋…）。 */
export interface Surface {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
}

/** 低於這個高度的家具，狗跳得上去：狗移動時不被它擋，站上去時模型會墊高。 */
export const DOG_CLIMB_H = 0.62;
/** 狗的移動碰撞半徑。 */
export const DOG_RADIUS = 0.35;

export type ActivityKind = 'cook' | 'toilet' | 'read' | 'sleep' | 'tv' | 'toy' | 'sun' | 'music' | 'peek';

export interface Spot {
  x: number;
  z: number;
  kind: ActivityKind;
  /** 面向哪裡（弧度，0 = +z）。 */
  face: number;
}

export interface HideSpot {
  x: number;
  z: number;
}

/** 地圖邊界 ±15，可走範圍收在 14.7 以內。 */
const BOUND = 14.7;

export class World {
  scene = new THREE.Scene();
  house: House;
  colliders: Collider[];
  /** 狗踩得上去的平面：矮的碰撞盒。 */
  surfaces: Surface[];
  hideSpots: HideSpot[];
  spots: Spot[];
  /** 狗的尋路網格。 */
  nav: Nav;
  private walls: Collider[];

  constructor() {
    this.scene.background = new THREE.Color('#9fd6ff');
    this.scene.fog = new THREE.Fog('#bfe4ff', 42, 110);
    // 沒有即時陰影：天空光打亮所有面，太陽光讓朝上和朝南的面亮一點，
    // 再從反方向補一點光，天花板和背光的牆才不會灰灰的
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#f6e6c6', 2.0));
    const sun = new THREE.DirectionalLight('#fff1d6', 1.35);
    sun.position.set(8, 20, 12);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight('#fff4e0', 0.75);
    fill.position.set(-6, -9, -8);
    this.scene.add(fill);

    this.house = buildHouse();
    this.scene.add(this.house.group);
    this.colliders = this.house.colliders;
    this.spots = this.house.spots;
    this.hideSpots = this.house.hideSpots;
    this.surfaces = lowSurfaces(this.colliders);
    this.walls = this.colliders.filter((c) => c.wall);
    this.nav = new Nav(
      this.colliders.filter((c) => !c.veil && c.h > DOG_CLIMB_H),
      DOG_RADIUS - 0.02,
      BOUND - DOG_RADIUS + 0.02,
    );
  }

  /** (x, z) 腳下的平面高度；地板是 0。 */
  surfaceY(x: number, z: number): number {
    let y = 0;
    for (const s of this.surfaces) {
      if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ && s.y > y) y = s.y;
    }
    return y;
  }

  /** 平面上的線段 (x1,z1)-(x2,z2) 是否被高於 minH 的東西擋住。狗看同伴用的。 */
  blocked(x1: number, z1: number, x2: number, z2: number, minH = 0.4): boolean {
    for (const c of this.colliders) {
      if (c.h < minH || c.pass) continue;
      if (segmentHitsBox(x1, z1, x2, z2, c, span)) return true;
    }
    return false;
  }

  /** 平面上的線段是不是被牆（從地板到天花板的那種）擋住。門和窗的開口不算。 */
  behindWall(x1: number, z1: number, x2: number, z2: number): boolean {
    for (const c of this.walls) {
      if (segmentHitsBox(x1, z1, x2, z2, c, span)) return true;
    }
    return false;
  }

  /**
   * 立體的視線：從 a 到 b 的線段有沒有被擋住。
   * 每個碰撞盒是從地板到 h 的方塊，線段在方塊範圍內只要有一段低於 h 就算被擋住。
   * 這樣沙發後面的狗打不到，但牠的頭露出來就打得到；窗戶（只有窗台那麼高）看得穿。
   */
  sightBlocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    for (const c of this.colliders) {
      if (c.pass) continue;
      if (!segmentHitsBox(ax, az, bx, bz, c, span)) continue;
      // 線段在這個盒子的範圍內，最低的地方
      const y0 = ay + (by - ay) * span[0];
      const y1 = ay + (by - ay) * span[1];
      if (Math.min(y0, y1) < c.h - 0.02) return true;
    }
    return false;
  }

  /**
   * 把半徑 r 的圓推出所有碰撞盒，並限制在地圖範圍內。
   * ignoreBelow：高度不超過這個值的碰撞盒不擋（狗用，矮家具可以踩上去）。
   */
  resolve(p: THREE.Vector3, r: number, ignoreBelow = 0) {
    for (const c of this.colliders) {
      if (c.h <= ignoreBelow || c.veil) continue;
      const nx = Math.max(c.minX, Math.min(p.x, c.maxX));
      const nz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
      const dx = p.x - nx;
      const dz = p.z - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          p.x = nx + (dx / d) * r;
          p.z = nz + (dz / d) * r;
        } else {
          // 圓心在盒子裡：從最近的一面推出去
          const left = p.x - c.minX + r;
          const right = c.maxX - p.x + r;
          const back = p.z - c.minZ + r;
          const front = c.maxZ - p.z + r;
          const m = Math.min(left, right, back, front);
          if (m === left) p.x = c.minX - r;
          else if (m === right) p.x = c.maxX + r;
          else if (m === back) p.z = c.minZ - r;
          else p.z = c.maxZ + r;
        }
      }
    }
    const lim = BOUND - r;
    p.x = Math.max(-lim, Math.min(lim, p.x));
    p.z = Math.max(-lim, Math.min(lim, p.z));
  }
}

/** 矮的碰撞盒本身就是狗踩得上去的平面。 */
export function lowSurfaces(colliders: Collider[]): Surface[] {
  return colliders
    .filter((c) => c.h <= DOG_CLIMB_H && !c.pass && !c.veil)
    .map((c) => ({ minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ, y: c.h }));
}

/** segmentHitsBox 算出來的進出位置（0–1）。 */
const span: [number, number] = [0, 1];

/** Liang–Barsky 線段對 AABB。有碰到時把線段進、出盒子的位置寫進 out。 */
function segmentHitsBox(x1: number, z1: number, x2: number, z2: number, c: Collider, out: [number, number]): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dz = z2 - z1;
  const clip = (p: number, q: number) => {
    if (Math.abs(p) < 1e-9) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  if (!(clip(-dx, x1 - c.minX) && clip(dx, c.maxX - x1) && clip(-dz, z1 - c.minZ) && clip(dz, c.maxZ - z1))) return false;
  out[0] = t0;
  out[1] = t1;
  return true;
}
