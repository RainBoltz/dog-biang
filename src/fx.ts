import * as THREE from 'three';
import type { Dog } from './dog';

/**
 * 狗頭上的提示符號和對話泡泡。
 * iPhone 靜音鍵可能讓網頁沒聲音，所以聲音線索都要有畫面提示；順便讓狗更有戲。
 * 符號有深度測試，隔著牆看不到，不會洩漏狗的位置。
 */

export type EmoteKind = 'alert' | 'sweat' | 'stars' | 'zzz' | 'note' | 'dust' | 'eyes';

const TAU = Math.PI * 2;

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  draw(g);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function star(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
  g.stroke();
}

function drop(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, tilt: number) {
  g.save();
  g.translate(cx, cy);
  g.rotate(tilt);
  g.beginPath();
  g.moveTo(0, -r * 1.7);
  g.bezierCurveTo(r * 1.1, -r * 0.3, r, r, 0, r);
  g.bezierCurveTo(-r, r, -r * 1.1, -r * 0.3, 0, -r * 1.7);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

const DRAW: Record<EmoteKind, (g: CanvasRenderingContext2D) => void> = {
  // 驚嚇：黃色爆炸框裡一個紅色驚嘆號
  alert(g) {
    g.lineJoin = 'round';
    g.fillStyle = '#ffe14d';
    g.strokeStyle = '#3a2200';
    g.lineWidth = 6;
    g.beginPath();
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * TAU;
      const r = i % 2 ? 40 : 58;
      g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#e53935';
    g.beginPath();
    g.moveTo(54, 30);
    g.lineTo(74, 30);
    g.lineTo(69, 74);
    g.lineTo(59, 74);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(64, 90, 9, 0, TAU);
    g.fill();
  },
  // 喘氣：三滴汗
  sweat(g) {
    g.fillStyle = '#7fd4ff';
    g.strokeStyle = '#1b6fa8';
    g.lineWidth = 5;
    g.lineJoin = 'round';
    drop(g, 38, 78, 15, -0.5);
    drop(g, 68, 52, 19, -0.15);
    drop(g, 100, 84, 13, 0.35);
  },
  // 昏迷：一圈星星，整張貼圖會轉
  stars(g) {
    g.fillStyle = '#ffd84d';
    g.strokeStyle = '#a86a00';
    g.lineWidth = 4;
    g.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      star(g, 64 + Math.cos(a) * 38, 64 + Math.sin(a) * 38, i === 0 ? 22 : 17);
    }
  },
  // 睡覺
  zzz(g) {
    g.font = '900 86px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 12;
    g.strokeStyle = '#27407a';
    g.strokeText('Z', 64, 68);
    g.fillStyle = '#e8f1ff';
    g.fillText('Z', 64, 68);
  },
  // 聽音樂：一個八分音符
  note(g) {
    g.fillStyle = '#ff7eb6';
    g.strokeStyle = '#7a1f4b';
    g.lineWidth = 6;
    g.lineJoin = 'round';
    g.beginPath();
    g.ellipse(48, 94, 22, 16, -0.4, 0, TAU);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(66, 90);
    g.lineTo(66, 22);
    g.quadraticCurveTo(96, 30, 100, 62);
    g.quadraticCurveTo(88, 46, 76, 46);
    g.lineTo(76, 90);
    g.closePath();
    g.fill();
    g.stroke();
  },
  // 裝昏迷偷看：一雙往旁邊瞄的眼睛
  eyes(g) {
    g.lineWidth = 6;
    g.strokeStyle = '#2b2b2b';
    for (const cx of [38, 90]) {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(cx, 64, 24, 30, 0, 0, TAU);
      g.fill();
      g.stroke();
      g.fillStyle = '#2b2b2b';
      g.beginPath();
      g.arc(cx + 10, 70, 11, 0, TAU);
      g.fill();
    }
  },
  // 溜走：一團灰塵
  dust(g) {
    g.fillStyle = '#f1ece2';
    g.strokeStyle = '#8f8676';
    g.lineWidth = 5;
    for (const [x, y, r] of [
      [44, 76, 26],
      [78, 66, 32],
      [64, 92, 22],
      [98, 90, 18],
    ]) {
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
      g.stroke();
    }
  },
};

interface Floating {
  sprite: THREE.Sprite;
  dog: Dog;
  age: number;
  life: number;
  size: number;
  aspect: number;
  /** 往上飄多少公尺。 */
  rise: number;
  /** 左右偏多少公尺。 */
  side: number;
  spin: number;
}

interface Persistent {
  sprite: THREE.Sprite;
  kind: EmoteKind;
  age: number;
}

export class Emotes {
  private textures = new Map<string, THREE.Texture>();
  private floating: Floating[] = [];
  private persistent = new Map<Dog, Persistent>();
  private heads = new WeakMap<Dog, THREE.Object3D | null>();
  private tmp = new THREE.Vector3();
  enabled = true;

  constructor(private scene: THREE.Scene) {}

  private texture(kind: EmoteKind) {
    let t = this.textures.get(kind);
    if (!t) {
      t = canvasTexture(128, 128, DRAW[kind]);
      this.textures.set(kind, t);
    }
    return t;
  }

  /** 對話泡泡的貼圖，依文字快取。 */
  private bubbleTexture(text: string) {
    const key = 'say:' + text;
    let t = this.textures.get(key);
    if (!t) {
      t = canvasTexture(256, 128, (g) => {
        g.lineJoin = 'round';
        g.fillStyle = '#ffffff';
        g.strokeStyle = '#3a2200';
        g.lineWidth = 7;
        g.beginPath();
        g.roundRect(8, 8, 240, 86, 30);
        g.fill();
        g.stroke();
        // 尾巴
        g.beginPath();
        g.moveTo(104, 92);
        g.lineTo(122, 122);
        g.lineTo(144, 92);
        g.closePath();
        g.fill();
        g.stroke();
        g.fillRect(100, 84, 48, 10);
        g.fillStyle = '#3a2200';
        const size = text.length > 5 ? 34 : text.length > 3 ? 42 : 52;
        g.font = `900 ${size}px UI, "PingFang TC", "Noto Sans TC", sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text, 128, 52);
      });
      this.textures.set(key, t);
    }
    return t;
  }

  private makeSprite(tex: THREE.Texture) {
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
    const s = new THREE.Sprite(mat);
    s.renderOrder = 10;
    this.scene.add(s);
    return s;
  }

  /** 狗頭頂上方的世界座標。 */
  private anchor(dog: Dog, out: THREE.Vector3) {
    let head = this.heads.get(dog);
    if (head === undefined || (head === null && dog.hasArt)) {
      // Crown 是頭的正中心（Head 的軸心在脖子）
      head = dog.root.getObjectByName('artDog')?.getObjectByName('Crown') ?? null;
      this.heads.set(dog, head);
    }
    if (head) {
      head.getWorldPosition(out);
      out.y += 0.46;
    } else {
      out.set(dog.pos.x, 1.15 + dog.lift, dog.pos.z);
    }
    return out;
  }

  /** 冒出一個符號，往上飄然後消失。 */
  pop(dog: Dog, kind: EmoteKind, life = 1, size = 0.5) {
    if (!this.enabled) return;
    this.floating.push({
      sprite: this.makeSprite(this.texture(kind)),
      dog,
      age: 0,
      life,
      size,
      aspect: 1,
      rise: 0.45,
      side: (Math.random() - 0.5) * 0.3,
      spin: 0,
    });
  }

  /** 狗說一句話。 */
  say(dog: Dog, text: string, life = 1.3) {
    if (!this.enabled) return;
    this.floating.push({
      sprite: this.makeSprite(this.bubbleTexture(text)),
      dog,
      age: 0,
      life,
      size: 0.42,
      aspect: 2,
      rise: 0.18,
      side: 0,
      spin: 0,
    });
  }

  /** 持續顯示的符號（昏迷的星星、喘氣的汗）。傳 null 取消。 */
  hold(dog: Dog, kind: EmoteKind | null) {
    const cur = this.persistent.get(dog);
    if (cur && cur.kind === kind) return;
    if (cur) {
      this.dispose(cur.sprite);
      this.persistent.delete(dog);
    }
    if (kind && this.enabled) this.persistent.set(dog, { sprite: this.makeSprite(this.texture(kind)), kind, age: 0 });
  }

  update(dt: number) {
    for (let i = this.floating.length - 1; i >= 0; i--) {
      const f = this.floating[i];
      f.age += dt;
      if (f.age >= f.life) {
        this.dispose(f.sprite);
        this.floating.splice(i, 1);
        continue;
      }
      const u = f.age / f.life;
      // 彈出來，最後淡掉
      const popIn = Math.min(1, f.age / 0.12);
      const scale = f.size * (0.4 + 0.6 * popIn) * (1 + 0.15 * Math.sin(Math.min(1, f.age / 0.25) * Math.PI));
      this.anchor(f.dog, this.tmp);
      f.sprite.position.set(this.tmp.x + f.side * u, this.tmp.y + f.rise * u, this.tmp.z);
      f.sprite.scale.set(scale * f.aspect, scale, 1);
      f.sprite.material.opacity = u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1;
      f.sprite.material.rotation = f.spin * f.age;
    }
    for (const [dog, p] of this.persistent) {
      p.age += dt;
      this.anchor(dog, this.tmp);
      const popIn = Math.min(1, p.age / 0.15);
      if (p.kind === 'stars') {
        // 星星在頭上轉圈
        p.sprite.position.set(this.tmp.x, this.tmp.y - 0.05, this.tmp.z);
        p.sprite.material.rotation = p.age * 2.6;
        p.sprite.scale.setScalar(0.62 * popIn);
      } else {
        p.sprite.position.set(this.tmp.x, this.tmp.y + Math.sin(p.age * 9) * 0.03, this.tmp.z);
        p.sprite.scale.setScalar(0.46 * popIn);
      }
    }
  }

  private dispose(sprite: THREE.Sprite) {
    this.scene.remove(sprite);
    sprite.material.dispose();
  }

  /** 新的一局：全部清掉。 */
  clear() {
    for (const f of this.floating) this.dispose(f.sprite);
    this.floating.length = 0;
    for (const p of this.persistent.values()) this.dispose(p.sprite);
    this.persistent.clear();
  }
}
