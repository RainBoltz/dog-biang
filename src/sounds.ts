import * as THREE from 'three';

/** public/sfx/ 裡的 18 個音效，全部由 audio/build_sfx.py 合成。 */
export const SFX_NAMES = [
  'biang_1',
  'biang_2',
  'biang_3',
  'biang_miss',
  'dog_ko',
  'dog_fake_hit',
  'dog_fake_peek',
  'dog_fake_creep',
  'dog_pant_loop',
  'dog_flee_steps_loop',
  'dog_cook_loop',
  'dog_toilet_loop',
  'dog_read_loop',
  'dog_sleep_loop',
  'dog_tv_loop',
  'dog_toy_loop',
  'player_step',
  'round_end',
] as const;

export type SfxName = (typeof SFX_NAMES)[number];

export class Sfx {
  readonly listener = new THREE.AudioListener();
  private buf: Partial<Record<SfxName, AudioBuffer>> = {};
  private loader = new THREE.AudioLoader();
  ready = false;

  async load() {
    await Promise.all(
      SFX_NAMES.map(
        (name) =>
          new Promise<void>((resolve) => {
            this.loader.load(
              `./sfx/${name}.wav`,
              (b) => {
                this.buf[name] = b;
                resolve();
              },
              undefined,
              () => resolve(),
            );
          }),
      ),
    );
    this.ready = true;
  }

  has(name: SfxName) {
    return !!this.buf[name];
  }

  /** 要在使用者點擊的處理函式裡呼叫，iPhone 才會出聲。 */
  resume() {
    const ctx = this.listener.context;
    if (ctx.state === 'suspended') void ctx.resume();
  }

  play(name: SfxName, volume = 1) {
    const b = this.buf[name];
    if (!b) return;
    const a = new THREE.Audio(this.listener);
    a.setBuffer(b);
    a.setVolume(volume);
    a.play();
  }

  /** 掛在物件上的位置音效。 */
  positional(name: SfxName, parent: THREE.Object3D, loop: boolean, volume = 1) {
    const b = this.buf[name];
    if (!b) return null;
    const a = new THREE.PositionalAudio(this.listener);
    a.setBuffer(b);
    a.setLoop(loop);
    a.setVolume(volume);
    a.setRefDistance(2);
    a.setRolloffFactor(1.2);
    a.setMaxDistance(30);
    parent.add(a);
    return a;
  }

  /** 喊中：三個裡隨機一個。 */
  biang() {
    const n = (1 + Math.floor(Math.random() * 3)) as 1 | 2 | 3;
    this.play(`biang_${n}`, 0.9);
  }
}
