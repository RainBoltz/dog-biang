import * as THREE from 'three';
import { blob, Builder, mat, type V3 } from './lowpoly';

/**
 * 第一人稱的手：比出手指槍，開槍時「ㄅㄧㄤˋㄅㄧㄤˋ」往後頓兩下。
 *
 * 手畫在自己的小場景裡、蓋在遊戲畫面上面，所以不會穿進牆壁，也不受場景的霧影響。
 * 手自己的座標：食指指向 -z（畫面裡面），拇指朝 +y，手腕在 +z。
 */

const SKIN = '#f7e6cb';
const SKIN_DARK = '#ecd3ae';

/** 兩聲之間隔多久。 */
const SECOND_SHOT_S = 0.17;
const FOV = 50;
/** 手離鏡頭多遠。 */
const DIST = 0.52;

const Y = new THREE.Vector3(0, 1, 0);

/** 兩點之間一節圓滾滾的指節：六角柱加兩頭的小圓球。 */
function limb(b: Builder, from: V3, to: V3, r0: number, r1: number, color = SKIN, flat: V3 = [1, 1, 1]) {
  const A = new THREE.Vector3(...from);
  const B = new THREE.Vector3(...to);
  const dir = new THREE.Vector3().subVectors(B, A);
  const len = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(Y, dir.normalize());
  const squash = new THREE.Matrix4().makeScale(...flat);
  const m = new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  b.add(new THREE.CylinderGeometry(r1, r0, len, 6, 1, true), squash.clone().multiply(m), color, 0.05);
  const ball = new THREE.IcosahedronGeometry(1, 0);
  b.add(ball, squash.clone().multiply(new THREE.Matrix4().compose(A, q, new THREE.Vector3(r0, r0, r0).multiplyScalar(1.04))), color, 0.05);
  b.add(ball, squash.clone().multiply(new THREE.Matrix4().compose(B, q, new THREE.Vector3(r1, r1, r1).multiplyScalar(1.04))), color, 0.05);
}

/** 圓角方塊：把球的每個點往方塊的角推。 */
const chunk = (round: number) => blob(1, (p) => p.set(Math.sign(p.x) * Math.abs(p.x) ** round, Math.sign(p.y) * Math.abs(p.y) ** round, Math.sign(p.z) * Math.abs(p.z) ** round));

function handGeo() {
  const b = new Builder(41);
  // 手掌（右手，掌心朝左、手背朝右）
  b.add(chunk(0.55), mat([0.002, -0.006, 0.004], [0, 0, 0], [0.03, 0.056, 0.058]), SKIN, 0.05);
  // 食指：兩節，往前伸，粗粗的
  limb(b, [0.004, 0.03, -0.044], [0.004, 0.036, -0.108], 0.0205, 0.0185);
  limb(b, [0.004, 0.036, -0.108], [0.004, 0.043, -0.168], 0.0185, 0.0155);
  // 中指、無名指、小指：捲起來貼在掌心，從左邊看得到三個指節
  for (let i = 0; i < 3; i++) {
    const y = 0.004 - i * 0.029;
    const r = 0.0165 - i * 0.0012;
    limb(b, [-0.002, y, -0.05 + i * 0.004], [-0.03, y - 0.002, -0.056 + i * 0.004], r, r * 0.95);
    limb(b, [-0.03, y - 0.002, -0.056 + i * 0.004], [-0.036, y - 0.003, -0.018 + i * 0.003], r * 0.95, r * 0.85, SKIN_DARK);
  }
  // 拇指根部的肉
  b.add(chunk(0.7), mat([-0.006, 0.026, 0.024], [0, 0, 0], [0.026, 0.03, 0.036]), SKIN, 0.05);
  // 手腕和前臂：往鏡頭右下方延伸
  limb(b, [0.003, -0.01, 0.05], [0.006, -0.022, 0.13], 0.04, 0.036, SKIN, [0.78, 1, 1]);
  limb(b, [0.006, -0.022, 0.13], [0.03, -0.13, 0.5], 0.036, 0.052, SKIN, [0.8, 1, 1]);
  return b.build();
}

/** 拇指，軸心在根部。 */
function thumbGeo() {
  const b = new Builder(43);
  limb(b, [0, 0, 0], [0.001, 0.05, -0.004], 0.021, 0.019);
  limb(b, [0.001, 0.05, -0.004], [0.002, 0.092, -0.012], 0.019, 0.016);
  return b.build();
}

/** 指尖的閃光：一顆尖尖的星星。 */
function flashGeo() {
  const b = new Builder(47);
  const spike = new THREE.ConeGeometry(0.2, 1, 4);
  for (let i = 0; i < 8; i++) {
    const long = i % 2 === 0;
    b.add(spike, mat([0, 0, 0], [0, 0, i * 45], [long ? 1 : 0.7, long ? 1 : 0.6, 0.5]).multiply(new THREE.Matrix4().makeTranslation(0, 0.5, 0)), long ? '#ffe066' : '#ffffff', 0);
  }
  b.add(new THREE.OctahedronGeometry(0.28, 0), mat([0, 0, 0], [0, 0, 0], [1, 1, 0.5]), '#ffffff', 0);
  return b.build();
}

/** 一下後座力：很快衝到頂，再慢慢回來。 */
function pulse(t: number) {
  if (t < 0) return 0;
  return Math.exp(-t * 13) * (1 - Math.exp(-t * 70)) * 1.35;
}

export interface HandInput {
  /** 這一局進行中才看得到手。 */
  visible: boolean;
  /** 走路的速度（0–1）。 */
  move: number;
  /** 視角每秒轉多少（弧度）。 */
  yawRate: number;
  pitchRate: number;
}

export class Hand {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 10);
  private root = new THREE.Group();
  private thumb: THREE.Mesh;
  private flash: THREE.Mesh;
  private rest = new THREE.Vector3();
  /** 開槍到現在過了多久；很大的值表示沒在開槍。 */
  private fireT = 99;
  /** 聽到第一聲、準備開槍。 */
  private readyT = 0;
  private shown = 0;
  private walkT = 0;
  private swayX = 0;
  private swayY = 0;
  private bob = 0;
  private clock = 0;

  constructor() {
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#e6cfa8', 1.9));
    const sun = new THREE.DirectionalLight('#fff3dc', 1.5);
    sun.position.set(-2, 4, 3);
    this.scene.add(sun);

    const material = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#3a2a1a' });
    this.root.add(new THREE.Mesh(handGeo(), material));
    this.thumb = new THREE.Mesh(thumbGeo(), material);
    this.thumb.position.set(0.001, 0.046, 0.022);
    this.root.add(this.thumb);
    this.flash = new THREE.Mesh(flashGeo(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false }));
    this.flash.position.set(0.004, 0.046, -0.205);
    this.flash.visible = false;
    this.root.add(this.flash);
    this.scene.add(this.root);
    this.resize(16 / 9);
  }

  /** 畫面比例改變：手固定在畫面右下、中間偏右的位置（最右下角是開槍按鈕）。 */
  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    const halfH = DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const halfW = halfH * aspect;
    this.rest.set(Math.min(halfW * 0.36, halfH * 0.86), -halfH * 0.62, -DIST);
  }

  /** 開一槍：往後頓兩下。 */
  fire() {
    this.fireT = 0;
    this.readyT = 0;
  }

  /** 聽到第一聲：手抬起來準備。 */
  cock() {
    this.readyT = 0.9;
  }

  /** 後座力目前有多大（測試用）。 */
  get kick() {
    return pulse(this.fireT) + pulse(this.fireT - SECOND_SHOT_S);
  }

  get visible() {
    return this.shown > 0.02;
  }

  update(dt: number, input: HandInput) {
    this.clock += dt;
    this.fireT += dt;
    this.readyT = Math.max(0, this.readyT - dt);
    this.shown += ((input.visible ? 1 : 0) - this.shown) * Math.min(1, dt * 7);

    // 走路時上下左右晃，轉視角時手慢半拍
    this.bob += (input.move - this.bob) * Math.min(1, dt * 8);
    this.walkT += dt * (5 + 6 * this.bob);
    const lag = (v: number, to: number) => v + (to - v) * Math.min(1, dt * 9);
    this.swayX = lag(this.swayX, THREE.MathUtils.clamp(input.yawRate * 0.02, -0.035, 0.035));
    this.swayY = lag(this.swayY, THREE.MathUtils.clamp(input.pitchRate * 0.02, -0.03, 0.03));

    const k1 = pulse(this.fireT);
    const k2 = pulse(this.fireT - SECOND_SHOT_S);
    const kick = k1 + k2;
    const ready = Math.min(1, this.readyT * 6);
    const breath = Math.sin(this.clock * 1.7);
    const hide = 1 - this.shown;

    this.root.position.set(
      this.rest.x + this.swayX + Math.cos(this.walkT * 0.5) * 0.007 * this.bob,
      this.rest.y - hide * 0.35 - this.swayY + Math.abs(Math.sin(this.walkT * 0.5)) * 0.01 * this.bob + breath * 0.002 + kick * 0.02 + ready * 0.018,
      this.rest.z + kick * 0.055,
    );
    // 食指大致指向畫面中央
    this.root.rotation.set(
      THREE.MathUtils.degToRad(9 + kick * 24 + ready * 7 + breath * 0.6 - hide * 30),
      THREE.MathUtils.degToRad(27 + this.swayX * 160 - kick * 3),
      THREE.MathUtils.degToRad(-4 - this.swayX * 120 + kick * 5),
      'YXZ',
    );
    // 拇指像擊錘一樣往前敲
    const hammer = pulse(this.fireT * 1.6) + pulse((this.fireT - SECOND_SHOT_S) * 1.6);
    this.thumb.rotation.set(THREE.MathUtils.degToRad(-12 - 46 * Math.min(1, hammer) + 10 * ready), 0, THREE.MathUtils.degToRad(4));

    // 指尖的閃光：每一聲閃一下
    const f = Math.max(this.flashAt(this.fireT), this.flashAt(this.fireT - SECOND_SHOT_S));
    this.flash.visible = f > 0;
    if (f > 0) {
      const s = 0.05 + (1 - f) * 0.1;
      this.flash.scale.set(s, s, s);
      this.flash.rotation.z = this.fireT * 9;
      (this.flash.material as THREE.MeshBasicMaterial).opacity = Math.min(1, f * 1.6);
    }
  }

  /** 閃光剩多少（1 → 0），0.09 秒內閃完。 */
  private flashAt(t: number) {
    return t >= 0 && t < 0.09 ? 1 - t / 0.09 : 0;
  }

  /** 蓋在已經畫好的遊戲畫面上。 */
  render(renderer: THREE.WebGLRenderer) {
    if (!this.visible) return;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
