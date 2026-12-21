import * as THREE from 'three';
import type { Params } from './config';
import type { Waypoint } from './nav';
import { DOG_CLIMB_H, DOG_RADIUS, type ActivityKind, type Spot, type World } from './world';

export type DogState = 'idle' | 'flee' | 'pant' | 'fake' | 'ko';
export type HitResult = 'none' | 'fake' | 'ko';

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

const dir = new THREE.Vector3();

function wrapAngle(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * 一隻狗的邏輯：狀態、移動、目擊同伴倒下、裝昏迷。
 * 牠看起來的樣子（模型、動作、表情）在 dog_view.ts。
 */
export class Dog {
  readonly id: number;
  readonly world: World;
  readonly root = new THREE.Group();
  /** 模型上的兩個點：肚子和頭頂。命中判定用牠們，這樣不管狗是站著、躺著還是探出半個身體都對得上。 */
  aimBody: THREE.Object3D | null = null;
  aimHead: THREE.Object3D | null = null;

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
  /** 第一次被喊中時裝昏迷騙過玩家。結算用。 */
  fooledOnce = false;
  /** 離開過原本的活動點（被嚇跑或爬走過）。之後不再做原本的活動。 */
  displaced = false;
  /** dog_flee_on_sight 開啟時：安定下來後這麼久內不會再被玩家嚇到。 */
  private sightGraceT = 0;
  /** 去目標的路上還沒走到的轉彎點（繞過牆、穿過門）。 */
  private route: Waypoint[] = [];

  constructor(id: number, spot: Spot, world: World) {
    this.id = id;
    this.world = world;
    this.spot = spot;
    this.activity = spot.kind;
    this.home = new THREE.Vector3(spot.x, 0, spot.z);
    this.root.position.copy(this.home);
    this.facing = spot.face;

    this.label = ACTIVITY_LABEL[spot.kind];
    this.root.rotation.y = this.facing;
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

  /** 身體中心（命中判定、準心對的地方）。模型還沒更新過時用位置估。 */
  aimPoint(out: THREE.Vector3) {
    if (this.aimBody) {
      this.aimBody.getWorldPosition(out);
      if (out.lengthSq() > 1e-6) return out;
    }
    return out.set(this.pos.x, 0.45 + this.lift, this.pos.z);
  }

  /** 頭頂。看得到頭就打得到。 */
  headPoint(out: THREE.Vector3) {
    if (this.aimHead) {
      this.aimHead.getWorldPosition(out);
      if (out.lengthSq() > 1e-6) return out;
    }
    return out.set(this.pos.x, (this.isDown ? 0.4 : 0.9) + this.lift, this.pos.z);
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

  /** 決定要去 (x, z)：找一條繞過牆的路。去不了的地方會改成最近、到得了的地方。 */
  private goTo(x: number, z: number) {
    this.route = this.world.nav.path(this.pos.x, this.pos.z, x, z);
    const end = this.route[this.route.length - 1];
    if (end) this.target.set(end.x, 0, end.z);
    else this.target.set(this.pos.x, 0, this.pos.z);
  }

  /** 沿著路走：回傳現在該往哪個方向（已經到了就是零向量）。 */
  private steer(out: THREE.Vector3) {
    while (this.route.length > 1 && Math.hypot(this.route[0].x - this.pos.x, this.route[0].z - this.pos.z) < 0.3) this.route.shift();
    const next = this.route[0];
    if (!next) return out.set(0, 0, 0);
    out.set(next.x - this.pos.x, 0, next.z - this.pos.z);
    if (out.lengthSq() > 1e-6) out.normalize();
    return out;
  }

  /** 離這趟路的終點還有多遠（直線）。 */
  private get remaining() {
    return Math.hypot(this.target.x - this.pos.x, this.target.z - this.pos.z);
  }

  /** 逃竄時隨機換方向，35% 機率改跑向一個躲藏點。 */
  private pickWander() {
    if (Math.random() < 0.35 && this.world.hideSpots.length) {
      const h = this.world.hideSpots[Math.floor(Math.random() * this.world.hideSpots.length)];
      this.goTo(h.x, h.z);
      this.wanderT = 1.2 + Math.random() * 1.4;
    } else {
      const a = Math.random() * Math.PI * 2;
      const d = 3 + Math.random() * 4;
      this.goTo(this.pos.x + Math.sin(a) * d, this.pos.z + Math.cos(a) * d);
      this.wanderT = 0.6 + Math.random() * 0.8;
    }
  }

  /** 在當下的位置安定下來，把這裡當成新的家。 */
  private settle() {
    this.state = 'idle';
    this.panicLeft = 0;
    this.hiding = false;
    this.holdT = 0;
    this.route = [];
    this.home.copy(this.pos).setY(0);
    if (Math.hypot(this.pos.x - this.spot.x, this.pos.z - this.spot.z) > 0.5) this.displaced = true;
    this.sightGraceT = this.graceS;
  }

  /** 裝昏迷爬走時挑一個躲藏點（偏好走起來近的，帶一點隨機）。 */
  private pickHide() {
    const spots = this.world.hideSpots;
    const walk = this.world.nav.distances(this.pos.x, this.pos.z, spots);
    let best = spots[0];
    let bestD = Infinity;
    spots.forEach((h, i) => {
      const real = Math.hypot(h.x - this.pos.x, h.z - this.pos.z);
      // 太近的點等於沒躲：牠會在原地「安定」，畫面卻說牠溜走了
      if (real < 2.5) return;
      const d = walk[i] + Math.random() * 4;
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    });
    this.goTo(best.x, best.z);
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
          const back = this.home.clone().sub(this.pos).setY(0).normalize();
          this.move(back, 1.6, dt);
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
          if (this.wanderT <= 0 || this.remaining < 0.6) this.pickWander();
          this.move(this.steer(dir), params.dog_flee_speed_mps, dt);
          if (this.panicLeft <= 0) this.settle();
          break;
        }
        // 裝昏迷的狗偷偷爬去躲藏點
        this.lostT += dt;
        const left = this.remaining;
        if (left > 0.6) this.move(this.steer(dir), params.dog_flee_speed_mps, dt);
        if (left <= 0.6 || this.lostT > params.fake_creep_settle_timeout_s) this.settle();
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

    this.root.rotation.y = this.facing;
  }
}
