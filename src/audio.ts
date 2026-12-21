/**
 * 最早期的合成嗶聲。現在音效都走 sounds.ts 的 wav 檔，
 * 這個只在 wav 還沒載入或載入失敗時當備援。
 */
export class Beeper {
  private ctx: AudioContext | null = null;

  private ensure() {
    if (!this.ctx) {
      // iOS：不是錄音狀態時把 audio session 設成 playback，靜音鍵才不會吃掉聲音。
      const nav = navigator as Navigator & { audioSession?: { type?: string } };
      if (nav.audioSession && !nav.audioSession.type?.includes('record')) {
        try {
          nav.audioSession.type = 'playback';
        } catch {
          // 不支援就算了
        }
      }
      this.ctx = new AudioContext();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'square', gain = 0.15, slide = 0) {
    const ctx = this.ensure();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), ctx.currentTime + dur);
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur);
  }

  bang() {
    this.tone(220, 0.12, 'square', 0.2, -150);
    setTimeout(() => this.tone(180, 0.14, 'square', 0.18, -120), 90);
  }

  hit() {
    this.tone(600, 0.25, 'triangle', 0.15, -400);
  }

  miss() {
    this.tone(300, 0.2, 'sine', 0.08, -100);
  }
}
