import * as THREE from 'three';
import { Builder, type Paint } from './lowpoly';
import type { Collider } from './world';

/**
 * 蓋場景用的工具箱。
 *
 * 所有東西都收進兩個網格：不透明的（牆、地板、家具…）和半透明的（玻璃、水）。
 * 家具用自己的座標寫（面向 +z、地板在 y = 0），再用 at() 擺到房間裡；
 * 碰撞盒跟著外觀一起加，所以看得到的東西和擋得住的東西不會對不上。
 */

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_PLANE = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const cylCache = new Map<string, THREE.BufferGeometry>();
const ballCache = new Map<number, THREE.BufferGeometry>();

const rad = THREE.MathUtils.degToRad;

export interface Tilt {
  /** 繞自己的中心轉（度）。 */
  rx?: number;
  ry?: number;
  rz?: number;
  /** 每一面的明暗隨機差多少。 */
  j?: number;
}

export class Kit {
  readonly solid = new Builder(11);
  readonly clear = new Builder(13);
  readonly colliders: Collider[] = [];
  private m = new THREE.Matrix4();
  private stack: THREE.Matrix4[] = [];
  private tmp = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  /** 把東西擺在 (x, z)、轉 yawDeg 度（0 = 面向 +z，90 = 面向 +x）。fn 裡用的是它自己的座標。 */
  at(x: number, z: number, yawDeg: number, fn: () => void, y = 0) {
    this.stack.push(this.m.clone());
    this.tmp.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(0, rad(yawDeg), 0)), this.s.set(1, 1, 1));
    this.m.multiply(this.tmp);
    fn();
    this.m.copy(this.stack.pop()!);
  }

  private local(x: number, y: number, z: number, sx: number, sy: number, sz: number, t?: Tilt) {
    this.e.set(rad(t?.rx ?? 0), rad(t?.ry ?? 0), rad(t?.rz ?? 0), 'YXZ');
    this.tmp.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e), this.s.set(sx, sy, sz));
    return new THREE.Matrix4().multiplyMatrices(this.m, this.tmp);
  }

  /** 盒子。x、z 是中心，y 是底面。 */
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: Paint, t?: Tilt, into = this.solid) {
    into.add(UNIT_BOX, this.local(x, y + h / 2, z, w, h, d, t), color, t?.j ?? 0.04);
  }

  /** 朝上的平面（地板、地毯）。 */
  plane(w: number, d: number, x: number, y: number, z: number, color: Paint, t?: Tilt, into = this.solid) {
    into.add(UNIT_PLANE, this.local(x, y, z, w, 1, d, t), color, t?.j ?? 0.04);
  }

  /** 圓柱或圓錐台。y 是底面。seg 越少越有稜角。 */
  cyl(rTop: number, rBot: number, h: number, x: number, y: number, z: number, color: Paint, seg = 8, t?: Tilt, into = this.solid) {
    const key = `${(rTop / (rBot || 1e-6)).toFixed(4)}/${seg}/${rBot === 0 ? 1 : 0}`;
    let g = cylCache.get(key);
    if (!g) {
      g = rBot === 0 ? new THREE.CylinderGeometry(1, 0, 1, seg) : new THREE.CylinderGeometry(rTop / rBot, 1, 1, seg);
      cylCache.set(key, g);
    }
    const r = rBot === 0 ? rTop : rBot;
    into.add(g, this.local(x, y + h / 2, z, r, h, r, t), color, t?.j ?? 0.05);
  }

  /** 有稜角的球。x、y、z 是中心。 */
  ball(rx: number, ry: number, rz: number, x: number, y: number, z: number, color: Paint, detail = 1, t?: Tilt, into = this.solid) {
    let g = ballCache.get(detail);
    if (!g) {
      g = new THREE.IcosahedronGeometry(1, detail);
      ballCache.set(detail, g);
    }
    into.add(g, this.local(x, y, z, rx, ry, rz, t), color, t?.j ?? 0.08);
  }

  /** 任意幾何。 */
  geo(g: THREE.BufferGeometry, x: number, y: number, z: number, color: Paint, scale: [number, number, number] = [1, 1, 1], t?: Tilt, into = this.solid) {
    into.add(g, this.local(x, y, z, scale[0], scale[1], scale[2], t), color, t?.j ?? 0.05);
  }

  /**
   * 碰撞盒（自己的座標，中心 x、z，寬 w、深 d，高 h）。
   * pass：只擋路，不擋視線和喊聲（水池、看得穿的東西）。
   */
  block(w: number, d: number, x: number, z: number, h: number, pass = false) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      this.p.set(x + (sx * w) / 2, 0, z + (sz * d) / 2).applyMatrix4(this.m);
      minX = Math.min(minX, this.p.x);
      maxX = Math.max(maxX, this.p.x);
      minZ = Math.min(minZ, this.p.z);
      maxZ = Math.max(maxZ, this.p.z);
    }
    const c: Collider = { minX, maxX, minZ, maxZ, h };
    if (pass) c.pass = true;
    this.colliders.push(c);
  }

  /** 自己的座標換成世界座標。 */
  toWorld(x: number, y: number, z: number) {
    return new THREE.Vector3(x, y, z).applyMatrix4(this.m);
  }
}

/** 用種子的亂數：每次建出來的場景都一樣。 */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
