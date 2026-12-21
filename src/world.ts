import * as THREE from 'three';

/** 軸對齊的碰撞盒。h 是頂面高度，用來判斷擋不擋視線。 */
export interface Collider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  h: number;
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

export type ActivityKind = 'cook' | 'toilet' | 'read' | 'sleep' | 'tv' | 'toy' | 'sun' | 'music' | 'peek';

export interface Spot {
  x: number;
  z: number;
  kind: ActivityKind;
  face: number;
}

export interface HideSpot {
  x: number;
  z: number;
}

/** 舊方塊場景的牆線段 [x1, z1, x2, z2]。美術場景載入後由 glb 重建碰撞。 */
const WALLS: [number, number, number, number][] = [
  [-12, -12, 6, -12],
  [-12, 4, -1, 4],
  [2, 4, 6, 4],
  [-12, -12, -12, 4],
  [6, -12, 6, -1],
  [6, 2, 6, 4],
  [-4, -12, -4, -6],
  [-4, -3, -4, 4],
  [-12, -4, -8, -4],
  [-5.5, -4, -4, -4],
  [0, -4, 0, 4],
  [0, -8, 6, -8],
];

/** 地圖邊界 ±15，可走範圍收在 14.7 以內。 */
const BOUND = 14.7;

export class World {
  scene = new THREE.Scene();
  colliders: Collider[] = [];
  /** 狗踩得上去的平面。方塊場景直接用矮的碰撞盒；美術場景由 glb 重建。 */
  surfaces: Surface[] = [];
  hideSpots: HideSpot[] = [];
  spots: Spot[] = [];
  /** 舊方塊場景。美術場景載入後隱藏，只有 ?art=0 看得到。 */
  group = new THREE.Group();

  constructor() {
    this.scene.background = new THREE.Color('#9fd3ff');
    this.scene.fog = new THREE.Fog('#9fd3ff', 30, 60);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#88aa66', 1.1));
    const sun = new THREE.DirectionalLight('#fff4dd', 1.4);
    sun.position.set(10, 20, 8);
    this.scene.add(sun);
    this.scene.add(this.group);
    this.build();
  }

  private mat(color: string) {
    return new THREE.MeshLambertMaterial({ color });
  }

  private box(x1: number, z1: number, x2: number, z2: number, height: number, color: string, y = 0, solid = true) {
    const w = Math.abs(x2 - x1);
    const d = Math.abs(z2 - z1);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 0.05), height, Math.max(d, 0.05)), this.mat(color));
    mesh.position.set((x1 + x2) / 2, y + height / 2, (z1 + z2) / 2);
    this.group.add(mesh);
    if (solid) {
      this.colliders.push({
        minX: Math.min(x1, x2),
        maxX: Math.max(x1, x2),
        minZ: Math.min(z1, z2),
        maxZ: Math.max(z1, z2),
        h: y + height,
      });
    }
    return mesh;
  }

  private build() {
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), this.mat('#7cc46a'));
    grass.rotation.x = -Math.PI / 2;
    this.group.add(grass);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 16), this.mat('#e8c99a'));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(-3, 0.01, -4);
    this.group.add(floor);

    // 外圍圍籬
    const fence = '#c89b6a';
    this.box(-15, -15, 15, -14.7, 1.2, fence);
    this.box(-15, 14.7, 15, 15, 1.2, fence);
    this.box(-15, -15, -14.7, 15, 1.2, fence);
    this.box(14.7, -15, 15, 15, 1.2, fence);

    // 牆
    const t = 0.25;
    const wall = '#f4efe6';
    for (const [x1, z1, x2, z2] of WALLS) {
      if (x1 === x2) this.box(x1 - t / 2, z1, x2 + t / 2, z2, 2.6, wall);
      else this.box(x1, z1 - t / 2, x2, z2 + t / 2, 2.6, wall);
    }

    // 家具
    this.box(-11.8, -11.8, -5, -10.8, 0.9, '#d9534f');
    this.box(-11.8, -10.8, -10.8, -5, 0.9, '#d9534f');
    this.box(-2, -11.6, 2, -10.6, 0.8, '#5b7fbf');
    this.box(5.2, -11.6, 5.8, -8.6, 1.4, '#333333');
    this.box(-11, 2, -10, 3.2, 0.6, '#ffffff');
    this.box(-3.6, -1, -1.2, 2.5, 0.6, '#e58fb1');
    this.box(4.8, -6, 5.8, -2, 1.6, '#8d6e63');
    this.box(1, -1, 3, 1, 0.7, '#a1887f');
    this.box(9, -12, 11.5, -9.5, 1.3, '#b5651d');

    // 院子的樹
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 2.2, 6), this.mat('#7a5230'));
    trunk.position.set(-8, 1.1, 10);
    this.group.add(trunk);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2, 0), this.mat('#3f9a45'));
    crown.position.set(-8, 3, 10);
    this.group.add(crown);
    this.colliders.push({ minX: -8.4, maxX: -7.6, minZ: 9.6, maxZ: 10.4, h: 2 });

    this.box(11, 8, 13, 10, 0.9, '#4caf50');
    this.box(-13, 8, -11, 9, 0.9, '#4caf50');
    this.box(3, 9, 6, 9.6, 0.5, '#a1724a');

    this.hideSpots = [
      { x: 0, z: -9.8 },
      { x: 4.2, z: -4 },
      { x: -2.4, z: 3.2 },
      { x: 4.2, z: -0.5 },
      { x: 10.2, z: -8.6 },
      { x: 12, z: 7 },
      { x: -12, z: 7.2 },
      { x: -9.8, z: -9.8 },
      { x: -6.5, z: 9.5 },
      { x: 4.5, z: 10.4 },
    ];

    this.spots = [
      { x: -9, z: -9.5, kind: 'cook', face: Math.PI },
      // 上廁所的狗坐在馬桶上（背對水箱）
      { x: -10.5, z: 2.42, kind: 'toilet', face: Math.PI },
      { x: 3.2, z: -1.6, kind: 'read', face: 0 },
      { x: -2.4, z: 0.5, kind: 'sleep', face: Math.PI / 2 },
      { x: 0, z: -9.6, kind: 'tv', face: Math.PI / 2 },
      { x: 8, z: 2, kind: 'toy', face: 0 },
      { x: -4, z: 11, kind: 'toy', face: Math.PI },
      { x: 12, z: -4, kind: 'sleep', face: -Math.PI / 2 },
      { x: -6, z: 0, kind: 'read', face: Math.PI },
      { x: 2, z: 6, kind: 'toy', face: 0 },
      { x: 8.8, z: 9.4, kind: 'sun', face: Math.PI },
      { x: -2.2, z: -9.2, kind: 'music', face: 0 },
      { x: -10.6, z: 0.2, kind: 'peek', face: Math.PI / 2 },
    ];

    this.surfaces = lowSurfaces(this.colliders);
  }

  /** (x, z) 腳下的平面高度；地板是 0。 */
  surfaceY(x: number, z: number): number {
    let y = 0;
    for (const s of this.surfaces) {
      if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ && s.y > y) y = s.y;
    }
    return y;
  }

  /** 線段 (x1,z1)-(x2,z2) 是否被高於 minH 的碰撞盒擋住。 */
  blocked(x1: number, z1: number, x2: number, z2: number, minH = 0.4): boolean {
    for (const c of this.colliders) {
      if (c.h < minH) continue;
      if (segmentHitsBox(x1, z1, x2, z2, c)) return true;
    }
    return false;
  }

  /**
   * 把半徑 r 的圓推出所有碰撞盒，並限制在地圖範圍內。
   * ignoreBelow：高度不超過這個值的碰撞盒不擋（狗用，矮家具可以踩上去）。
   */
  resolve(p: THREE.Vector3, r: number, ignoreBelow = 0) {
    for (const c of this.colliders) {
      if (c.h <= ignoreBelow) continue;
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
    .filter((c) => c.h <= DOG_CLIMB_H)
    .map((c) => ({ minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ, y: c.h }));
}

/** Liang–Barsky 線段對 AABB。 */
function segmentHitsBox(x1: number, z1: number, x2: number, z2: number, c: Collider): boolean {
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
  return clip(-dx, x1 - c.minX) && clip(dx, c.maxX - x1) && clip(-dz, z1 - c.minZ) && clip(dz, c.maxZ - z1);
}
