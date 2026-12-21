import * as THREE from 'three';
import type { Params } from './config';
import { DOG_CLIMB_H, type ActivityKind, type Spot, type World } from './world';

export type DogState = 'idle' | 'flee' | 'pant' | 'fake' | 'ko';
export type HitResult = 'none' | 'fake' | 'ko';

const COAT_COLORS = ['#d9a066', '#f2e3c6', '#8a5a3b', '#3d3a38', '#f5f0e8', '#c77b4a', '#b0a090', '#e6c27a'];

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  cook: '做菜',
  toilet: '上廁所',
  read: '看書',
  sleep: '睡覺',
  tv: '看電視',
  toy: '玩玩具',
  sun: '曬太陽',
  music: '聽音樂',
  peek: '躲貓貓',
};

/** 狗的移動碰撞半徑。 */
const DOG_RADIUS = 0.35;

function wrapAngle(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * 一隻狗：狀態、移動、目擊同伴倒下、裝昏迷。
 * 這裡同時建一隻方塊狗（?art=0 用）；美術模型載入後方塊狗會被藏起來。
 */
export class Dog {
  readonly id: number;
  readonly world: World;
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  private head: THREE.Group;
  private tail: THREE.Mesh;
  private eyeL: THREE.Mesh;
  private eyeR: THREE.Mesh;
  private legs: THREE.Mesh[] = [];

  state: DogState = 'idle';
  /** 會裝昏迷的狗：第一次被喊中只是裝的。 */
  faker = false;
  activity: ActivityKind;
  spot: Spot;
  home: THREE.Vector3;
  facing = 0;
  stamina = 0;
  pantT = 0;
  lostT = 0;
  actionT = 0;
  anim = Math.random() * 10;
  peekT = 3;
  /** 大於 0 表示裝昏迷的狗正在睜眼偷看。 */
  peeking = 0;
  backTurnedT = 0;
  /** 這次裝昏迷已經躺了多久。 */
  downT = 0;
  target = new THREE.Vector3();
  hiding = false;
  prop: THREE.Mesh | null = null;
  label = '';
  panicLeft = 0;
  wanderT = 0;
  /** 腳下平面的高度（床、沙發、茶几…），平滑過。模型和命中點都會墊高這麼多。 */
  lift = 0;
  /** 大於 0 時雖然已經在逃，但還停在原地（先播完活動的結束動作，或裝昏迷的狗正在爬起來）。 */
  holdT = 0;
  /** 由美術層設定：現在被嚇到的話，結束動作要播多久。方塊狗是 0。 */
  exitHold = 0;
  /** 由美術層設定：裝昏迷的狗爬起來要多久。 */
  getUpHold = 0;
  /** 由美術層設定：一次睜眼轉頭要多久。 */
  peekLen = 0.7;
  /** 已經換上美術模型（方塊狗被藏起來）。 */
  hasArt = false;
  /** 第一次被喊中時裝昏迷騙過玩家。結算用。 */
  fooledOnce = false;
  /** 離開過原本的活動點（被嚇跑或爬走過）。之後不再做原本的活動。 */
  displaced = false;
  /** dog_flee_on_sight 開啟時：安定下來後這麼久內不會再被玩家嚇到。 */
  private sightGraceT = 0;

  constructor(id: number, spot: Spot, world: World) {
    this.id = id;
    this.world = world;
    this.spot = spot;
    this.activity = spot.kind;
    this.home = new THREE.Vector3(spot.x, 0, spot.z);
    this.root.position.copy(this.home);
    this.facing = spot.face;

    const coat = new THREE.MeshLambertMaterial({ color: COAT_COLORS[id % COAT_COLORS.length] });
    const dark = new THREE.MeshLambertMaterial({ color: '#222' });
    this.root.add(this.body);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.8), coat);
    torso.position.y = 0.42;
    this.body.add(torso);

    this.head = new THREE.Group();
    this.head.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.36, 0.36), coat));
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.2), coat);
    muzzle.position.set(0, -0.08, 0.26);
    this.head.add(muzzle);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.04), dark);
    nose.position.set(0, -0.04, 0.37);
    this.head.add(nose);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.06), coat);
      ear.position.set(side * 0.17, 0.22, -0.05);
      this.head.add(ear);
    }
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#111' });
    this.eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.02), eyeMat);
    this.eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.02), eyeMat);
    this.eyeL.position.set(-0.1, 0.05, 0.185);
    this.eyeR.position.set(0.1, 0.05, 0.185);
    this.head.add(this.eyeL, this.eyeR);
    this.head.position.set(0, 0.68, 0.48);
    this.body.add(this.head);

    for (const [x, z] of [
      [-0.14, 0.28],
      [0.14, 0.28],
      [-0.14, -0.28],
      [0.14, -0.28],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.26, 0.11), coat);
      leg.position.set(x, 0.13, z);
      this.body.add(leg);
      this.legs.push(leg);
    }

    this.tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.34), coat);
    this.tail.position.set(0, 0.55, -0.52);
    this.tail.rotation.x = -0.6;
    this.body.add(this.tail);

    this.label = ACTIVITY_LABEL[spot.kind];
    this.addProp();
    this.applyPose();
  }

  /** 方塊狗的活動道具。 */
  private addProp() {
    const mat = (c: string) => new THREE.MeshLambertMaterial({ color: c });
    let prop: THREE.Mesh | null = null;
    switch (this.activity) {
      case 'cook':
        prop = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.14, 8), mat('#888'));
        prop.position.set(0, 0.95, 0.75);
        break;
      case 'read':
        prop = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.3), mat('#ffd166'));
        prop.position.set(0, 0.12, 0.75);
        break;
      case 'toy':
        prop = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), mat('#ef476f'));
        prop.position.set(0.2, 0.13, 0.8);
        break;
      case 'tv':
        prop = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.3), mat('#4cc9f0'));
        prop.position.set(0, 0.04, 0.7);
        break;
      case 'toilet':
        prop = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.3), mat('#ffffff'));
        prop.position.set(0, 0.01, 0.6);
        break;
      case 'sleep':
        prop = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.1, 6, 12), mat('#9b5de5'));
        prop.rotation.x = Math.PI / 2;
        prop.position.set(0, 0.08, 0);
        break;
    }
    if (prop) {
      this.prop = prop;
      this.root.add(prop);
    }
  }

  get pos() {
    return this.root.position;
  }

  get isDown() {
    return this.state === 'ko' || this.state === 'fake';
  }

  turnToward(angle: number, dt: number, rate = 6) {
    this.facing += wrapAngle(angle - this.facing) * Math.min(1, dt * rate);
  }

  move(dir: THREE.Vector3, speed: number, dt: number) {
    const p = this.pos;
    p.x += dir.x * speed * dt;
    p.z += dir.z * speed * dt;
    // 矮家具（床、沙發、茶几）狗跳得上去，不擋
    this.world.resolve(p, DOG_RADIUS, DOG_CLIMB_H);
    if (dir.lengthSq() > 1e-6) this.turnToward(Math.atan2(dir.x, dir.z), dt);
  }

  /** 命中判定用的身體中心：高度約 0.45 m，站在家具上時跟著墊高。 */
  aimPoint(out: THREE.Vector3) {
    return out.set(this.pos.x, 0.45 + this.lift, this.pos.z);
  }

  /** 看不看得到某個位置。只有 dog_flee_on_sight 開啟時才會用到。 */
  sees(p: THREE.Vector3, params: Params) {
    const dx = p.x - this.pos.x;
    const dz = p.z - this.pos.z;
    if (Math.hypot(dx, dz) > params.dog_sight_m) return false;
    const off = wrapAngle(Math.atan2(dx, dz) - this.facing);
    if (Math.abs(off) > THREE.MathUtils.degToRad(params.dog_fov_deg / 2)) return false;
    return !this.world.blocked(this.pos.x, this.pos.z, p.x, p.z, 1.2);
  }

  hears(p: THREE.Vector3, params: Params) {
    return this.pos.distanceTo(p) < params.dog_hear_m;
  }

  /** 有沒有目擊在 (x, z) 倒下的同伴：前方視野內、距離內、中間沒被擋住。 */
  witnesses(x: number, z: number, params: Params) {
    if (this.state === 'ko' || this.state === 'fake') return false;
    const dx = x - this.pos.x;
    const dz = z - this.pos.z;
    if (Math.hypot(dx, dz) > params.witness_distance_m) return false;
    const off = wrapAngle(Math.atan2(dx, dz) - this.facing);
    if (Math.abs(off) > THREE.MathUtils.degToRad(params.witness_fov_deg / 2)) return false;
    return !this.world.blocked(this.pos.x, this.pos.z, x, z, 1.2);
  }

  /** 被嚇到：開始逃竄 panic_duration_s 秒。 */
  panic(params: Params) {
    if (this.state === 'ko' || this.state === 'fake') return;
    this.panicLeft = params.panic_duration_s;
    if (this.state !== 'flee') {
      // 正在做活動時被嚇到：先在原地播完結束動作，再跑
      if (this.state === 'idle') this.holdT = this.exitHold;
      this.state = 'flee';
      this.stamina = 0;
    }
    this.hiding = false;
    this.wanderT = 0;
  }

  /** 逃竄時隨機換方向，35% 機率改跑向一個躲藏點。 */
  private pickWander() {
    if (Math.random() < 0.35 && this.world.hideSpots.length) {
      const h = this.world.hideSpots[Math.floor(Math.random() * this.world.hideSpots.length)];
      this.target.set(h.x, 0, h.z);
    } else {
      const a = Math.random() * Math.PI * 2;
      const d = 3 + Math.random() * 4;
      this.target.set(this.pos.x + Math.sin(a) * d, 0, this.pos.z + Math.cos(a) * d);
    }
    this.wanderT = 0.6 + Math.random() * 0.8;
  }

  /** 在當下的位置安定下來，把這裡當成新的家。 */
  private settle() {
    this.state = 'idle';
    this.panicLeft = 0;
    this.hiding = false;
    this.holdT = 0;
    this.home.copy(this.pos).setY(0);
    if (Math.hypot(this.pos.x - this.spot.x, this.pos.z - this.spot.z) > 0.5) this.displaced = true;
    this.sightGraceT = this.graceS;
  }

  /** 裝昏迷爬走時挑一個躲藏點（偏好近的，帶一點隨機）。 */
  private pickHide() {
    let best = this.world.hideSpots[0];
    let bestD = Infinity;
    for (const h of this.world.hideSpots) {
      const real = Math.hypot(h.x - this.pos.x, h.z - this.pos.z);
      // 太近的點等於沒躲：牠會在原地「安定」，畫面卻說牠溜走了
      if (real < 2.5) continue;
      const d = real + Math.random() * 4;
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    }
    this.target.set(best.x, 0, best.z);
  }

  /** 被喊中。會裝昏迷的狗第一次只是裝的，再中一次才真昏迷。 */
  hit(): HitResult {
    if (this.state === 'ko') return 'none';
    if (this.state === 'fake') {
      this.state = 'ko';
      return 'ko';
    }
    if (this.faker) {
      this.state = 'fake';
      this.fooledOnce = true;
      this.peekT = 3;
      this.peeking = 0;
      this.backTurnedT = 0;
      this.downT = 0;
      this.holdT = 0;
      return 'fake';
    }
    this.state = 'ko';
    return 'ko';
  }

  private graceS = 0;

  update(dt: number, player: THREE.Vector3, playerYaw: number, params: Params) {
    this.anim += dt;
    this.graceS = params.dog_return_after_lost_s;
    const surface = this.world.surfaceY(this.pos.x, this.pos.z);
    this.lift += (surface - this.lift) * Math.min(1, dt * 14);

    switch (this.state) {
      case 'idle':
        this.actionT -= dt;
        if (params.dog_flee_on_sight) {
          // 待定的玩法：看到（或聽到）玩家就逃。預設關閉。
          this.sightGraceT -= dt;
          if (this.sightGraceT <= 0 && (this.sees(player, params) || this.hears(player, params))) {
            this.panic(params);
            break;
          }
        }
        if (this.home.distanceTo(this.pos) > 0.4) {
          const dir = this.home.clone().sub(this.pos).setY(0).normalize();
          this.move(dir, 1.6, dt);
        } else {
          this.turnToward(this.spot.face, dt, 3);
        }
        break;

      case 'flee': {
        if (this.holdT > 0) {
          this.holdT -= dt;
          break;
        }
        if (this.panicLeft > 0) {
          // 目擊同伴倒下的逃竄
          this.panicLeft -= dt;
          this.stamina += dt;
          if (this.stamina > params.dog_flee_stamina_s) {
            this.state = 'pant';
            this.pantT = params.dog_pant_rest_s;
            break;
          }
          this.wanderT -= dt;
          const toTarget = this.target.clone().sub(this.pos).setY(0);
          if (this.wanderT <= 0 || toTarget.length() < 0.6) this.pickWander();
          const dir = this.target.clone().sub(this.pos).setY(0);
          if (dir.lengthSq() > 1e-4) dir.normalize();
          this.move(dir, params.dog_flee_speed_mps, dt);
          if (this.panicLeft <= 0) this.settle();
          break;
        }
        // 裝昏迷的狗偷偷爬去躲藏點
        this.lostT += dt;
        const toTarget = this.target.clone().sub(this.pos).setY(0);
        let dir = new THREE.Vector3();
        if (toTarget.length() > 0.6) dir = toTarget.normalize();
        this.move(dir, params.dog_flee_speed_mps, dt);
        if (toTarget.length() <= 0.6 || this.lostT > params.fake_creep_settle_timeout_s) this.settle();
        break;
      }

      case 'pant':
        this.pantT -= dt;
        this.panicLeft -= dt;
        if (this.pantT <= 0) {
          this.stamina = 0;
          if (this.panicLeft > 0) {
            this.state = 'flee';
            this.wanderT = 0;
          } else {
            this.settle();
          }
        }
        break;

      case 'fake': {
        const dist = this.pos.distanceTo(player);
        // 玩家是不是背對這隻狗
        const off = wrapAngle(Math.atan2(this.pos.x - player.x, this.pos.z - player.z) - (playerYaw + Math.PI));
        if (Math.abs(off) > Math.PI / 2) this.backTurnedT += dt;
        else this.backTurnedT = 0;
        this.downT += dt;
        // 至少先躺 fake_min_down_s 秒。不然從 6 m 外喊中時，牠連倒都沒倒就跑了。
        const canCreep = this.downT >= params.fake_min_down_s;
        if (canCreep && (dist > params.fake_creep_away_distance_m || this.backTurnedT > params.fake_creep_away_back_turned_s)) {
          this.state = 'flee';
          this.stamina = 0;
          this.lostT = 0;
          this.hiding = false;
          this.panicLeft = 0;
          this.peeking = 0;
          this.holdT = this.getUpHold;
          this.pickHide();
          break;
        }
        // 每隔 fake_peek_interval_s 睜眼偷看一次，不管玩家離多近
        if (this.peeking > 0) {
          this.peeking = Math.max(0, this.peeking - dt);
          if (this.peeking === 0) {
            const [lo, hi] = params.fake_peek_interval_s;
            this.peekT = lo + Math.random() * (hi - lo);
          }
        } else {
          this.peekT -= dt;
          if (this.peekT <= 0) this.peeking = this.peekLen;
        }
        break;
      }
    }

    if (this.prop) this.prop.visible = this.state === 'idle';
    this.root.rotation.y = this.facing;
    this.applyPose();
  }

  /** 方塊狗的姿勢。 */
  private applyPose() {
    const b = this.body;
    b.rotation.set(0, 0, 0);
    b.position.set(0, this.lift, 0);
    this.head.rotation.set(0, 0, 0);
    this.eyeL.visible = this.eyeR.visible = true;
    this.eyeL.scale.set(1, 1, 1);
    this.eyeR.scale.set(1, 1, 1);
    for (const leg of this.legs) leg.rotation.set(0, 0, 0);
    this.tail.rotation.z = Math.sin(this.anim * 8) * 0.4;

    switch (this.state) {
      case 'idle':
        if (this.activity === 'sleep') {
          b.position.y += -0.12;
          this.head.rotation.x = 0.5;
          this.eyeL.scale.y = 0.2;
          this.eyeR.scale.y = 0.2;
        }
        b.position.y += Math.sin(this.anim * 3) * 0.015;
        break;
      case 'flee': {
        const s = Math.sin(this.anim * 16);
        this.legs[0].rotation.x = s;
        this.legs[3].rotation.x = s;
        this.legs[1].rotation.x = -s;
        this.legs[2].rotation.x = -s;
        b.position.y += Math.abs(s) * 0.05;
        break;
      }
      case 'pant':
        this.head.rotation.x = Math.sin(this.anim * 12) * 0.08 + 0.15;
        break;
      case 'fake':
        b.rotation.z = Math.PI / 2;
        b.position.y += 0.2;
        for (const leg of this.legs) leg.rotation.z = 0;
        this.tail.rotation.z = Math.sin(this.anim * 20) > 0.9 ? 0.5 : 0;
        if (this.peeking > 0) {
          this.eyeL.scale.y = 1;
          this.eyeR.scale.y = 0.15;
        } else {
          this.eyeL.scale.y = 0.15;
          this.eyeR.scale.y = 0.15;
        }
        break;
      case 'ko':
        b.rotation.z = Math.PI;
        b.position.y += 0.36;
        this.legs[0].rotation.z = 0.5;
        this.legs[1].rotation.z = -0.5;
        this.legs[2].rotation.x = 0.6;
        this.legs[3].rotation.x = -0.6;
        this.head.rotation.z = 0.3;
        this.eyeL.scale.y = 0.15;
        this.eyeR.scale.y = 0.15;
        this.tail.rotation.z = 0;
        break;
    }
  }
}
