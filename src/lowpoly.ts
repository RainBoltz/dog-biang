import * as THREE from 'three';

/**
 * 低面數幾何工具。狗、場景、手都用這一套：
 * 把很多小零件收集成一個網格，每個三角形自己一個法線和顏色，看起來就是一片一片的切面。
 */

export type V3 = [number, number, number];

export type Paint = string | ((centroid: THREE.Vector3, normal: THREE.Vector3) => string | null);

const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const vc = new THREE.Vector3();
const vn = new THREE.Vector3();
const vcen = new THREE.Vector3();
const tmpColor = new THREE.Color();

/** 把很多小零件收集成一個網格。每個三角形自己一個法線和顏色，看起來就是一片一片的切面。 */
export class Builder {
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

export const deg = THREE.MathUtils.degToRad;

export function mat(pos: V3 = [0, 0, 0], rotDeg: V3 = [0, 0, 0], scale: V3 | number = 1) {
  const s = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(rotDeg[0]), deg(rotDeg[1]), deg(rotDeg[2]), 'XYZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(...pos), q, s);
}

/** 低面數的球，每個頂點再丟給 shape 去捏形狀（p 進來時是單位球上的點）。 */
export function blob(detail: number, shape?: (p: THREE.Vector3) => void) {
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
export function flap(a: V3, b: V3, c: V3, thick = 0.02) {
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

export const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
export const box = (b: Builder, size: V3, pos: V3, rot: V3, color: string, jitter = 0.04) => b.add(UNIT_BOX, mat(pos, rot, size), color, jitter);
