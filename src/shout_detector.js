// 麥克風「ㄅㄧㄤˋㄅㄧㄤˋ」偵測：短促起音 ×2，不做語音辨識。
// 另外會擋掉單一段聲音（狗的昏迷聲、煮飯聲、同一聲裡的小起伏、連續的聲音）。
// start() 必須在使用者點擊或觸控的處理函式裡呼叫（iPhone Safari 的限制）。

const DEFAULT_PARAMS = {
  shout_double_min_gap_s: 0.15,
  shout_double_max_gap_s: 0.8,
  shout_cooldown_s: 0.6,
};

export class ShoutDetector {
  constructor(opts = {}) {
    this.params = { ...DEFAULT_PARAMS, ...(opts.params || {}) };
    this.onFire = opts.onFire || (() => {});
    this.onOnset = opts.onOnset || (() => {});
    this.onLevel = opts.onLevel || (() => {});
    this.onCalibration = opts.onCalibration || (() => {});

    this.hopMs = 10;
    /** 起音要比前一段背景大聲這麼多 dB。 */
    this.onsetRiseDb = 9;
    this.marginAboveNoiseDb = 12;
    this.minOnsetGapS = 0.09;
    this.dipDb = 4;
    this.reattackRiseDb = 6;
    this.reattackJumpDb = 5;
    /** 連續超過這麼久的聲音（講話、電視）當作持續噪音。 */
    this.maxOnsetLenS = 0.7;
    /** 兩聲間隔成立後，再等這麼久看第二聲才決定開不開槍。 */
    this.confirmWindowS = 0.07;
    this.confirmReboundDb = 6;
    /** 第二聲 450 Hz 以下能量比例 ≥ 這個值：狗的昏迷聲。 */
    this.koSubMin = 0.85;
    /** 第二聲 2 kHz 以下能量比例 < 這個值：煮飯的嘶嘶聲。 */
    this.hissMidMax = 0.15;
    /** 第二聲峰值只比門檻高不到這麼多 dB：同一聲裡的小起伏。 */
    this.secondPeakAboveThrDb = 8;
    /** 兩聲之間音量至少要掉這麼多 dB，否則是一段連續的聲音。 */
    this.minValleyDropDb = 8;
    this.voicedFracMin = 0.5;

    this.calibrationNoiseS = 1.5;
    this.calibrationShoutTimeoutS = 8;
    this.calibrationShouts = this.params.calibration_shouts || 3;
    this.calibrationGapS = 0.35;

    this.ctx = null;
    this.stream = null;
    this.running = false;
    this.noiseDb = -60;
    this.thresholdDb = -40;
    this.calibrated = false;
    /** 'idle' | 'noise' | 'waitShout' | 'detect' */
    this.mode = 'idle';
    this._resetRuntime();
  }

  _resetRuntime() {
    this.hist = [];
    this.lastOnsetT = -1;
    this.pendingOnsetT = -1;
    this.deferredFire = null;
    this.confirm = null;
    this.cooldownUntil = -1;
    this.inSound = false;
    this.segPeak = -120;
    this.segMin = -120;
    this.dipped = false;
    this.soundStartT = 0;
    this.calibStartT = 0;
    this.calibNoise = [];
    this.calibShoutPeak = -120;
    this.calibShoutSeen = false;
    this.calibPeaks = [];
    this.calibQuietSince = -1;
  }

  get supported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  async start() {
    if (!this.supported) throw Error('mic-unsupported');
    this.stream = await navigator.mediaDevices.getUserMedia({
      // 開回音消除和噪音抑制；關自動增益，否則門檻會不準。
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      video: false,
    });
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.src = this.ctx.createMediaStreamSource(this.stream);
    // 300 Hz 高通：濾掉手持摩擦和風聲這類低頻。
    this.hp = this.ctx.createBiquadFilter();
    this.hp.type = 'highpass';
    this.hp.frequency.value = 300;
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.freq = null;
    this.src.connect(this.hp).connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);
    this.running = true;
    this._timer = setInterval(() => this._tick(), this.hopMs);
    return true;
  }

  stop() {
    this.running = false;
    clearInterval(this._timer);
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ctx) this.ctx.close();
    this.stream = null;
    this.ctx = null;
  }

  /** 校正：先量環境噪音，再請玩家喊 calibrationShouts 次。 */
  beginCalibration() {
    this._resetRuntime();
    this.mode = 'noise';
    this.calibStartT = this._now();
    this.onCalibration({ phase: 'noise', message: '請先安靜一下' });
  }

  /** 跳過校正：直接用目前的門檻開始偵測。 */
  skipCalibration() {
    if (this.mode === 'detect') return;
    if (this.mode === 'noise' && this.calibNoise.length) {
      this.noiseDb = this._percentile(this.calibNoise, 0.8);
      this.thresholdDb = this.noiseDb + this.marginAboveNoiseDb;
    }
    this.mode = 'detect';
    this.pendingOnsetT = -1;
  }

  _now() {
    return this.ctx ? this.ctx.currentTime : performance.now() / 1000;
  }

  _levelDb() {
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    const rms = Math.sqrt(sum / this.buf.length);
    return 20 * Math.log10(rms + 1e-8);
  }

  _percentile(arr, p) {
    if (!arr.length) return -60;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(p * s.length))];
  }

  _tick() {
    if (!this.running) return;
    const now = this._now();
    const db = this._levelDb();
    this.hist.push(db);
    if (this.hist.length > 40) this.hist.shift();
    const floor = this._percentile(this.hist.slice(0, Math.max(1, this.hist.length - 3)), 0.2);
    const above = db > this.thresholdDb;
    const rising = db - floor > this.onsetRiseDb;
    let onset = false;

    if (!this.inSound && above && rising && now - this.lastOnsetT > this.minOnsetGapS) {
      onset = true;
      this.inSound = true;
      this.soundStartT = now;
      this.segStartT = now;
      this.segOnsets = 1;
      this.lastOnsetT = now;
    }

    if (onset) {
      this.segPeak = db;
      this.segMin = db;
      this.dipped = false;
    } else if (this.inSound && this.mode !== 'noise') {
      // 同一段聲音裡的再次起音（兩聲黏在一起喊）
      this.segPeak = Math.max(this.segPeak, db);
      if (db < this.segPeak - this.dipDb) this.dipped = true;
      const prev = this.prevDb ?? db;
      const jump = db - prev;
      const wasFlat = prev <= (this.prev2Db ?? db) + 0.3;
      if (this.dipped) this.segMin = Math.min(this.segMin, db);
      if (
        ((this.dipped && db - this.segMin >= this.reattackRiseDb) || (wasFlat && jump >= this.reattackJumpDb)) &&
        above &&
        now - this.lastOnsetT > this.minOnsetGapS
      ) {
        onset = true;
        this.soundStartT = now;
        this.lastOnsetT = now;
        this.segOnsets = (this.segOnsets || 0) + 1;
        this.segPeak = db;
        this.segMin = db;
        this.dipped = false;
      }
    }

    const quietRef = this.mode === 'noise' ? floor : Math.min(floor, this.noiseDb);
    if (this.inSound && db < quietRef + 6) {
      // 這段聲音結束了
      const sinceOnset = now - this.soundStartT;
      this.inSound = false;
      const segLen = now - this.segStartT;
      if (this.segOnsets >= 3) this.deferredFire = null;
      if (this.deferredFire && segLen <= this.maxOnsetLenS) {
        const f = this.deferredFire;
        this.deferredFire = null;
        this.onFire(f);
      }
      if (segLen > this.maxOnsetLenS) {
        // 太長：當作持續噪音，這一段裡的起音都不算
        this.deferredFire = null;
        if (this.pendingOnsetT >= this.segStartT) this.pendingOnsetT = -1;
        onset = false;
      } else if (sinceOnset > this.maxOnsetLenS) {
        if (this.pendingOnsetT === this.soundStartT) this.pendingOnsetT = -1;
        onset = false;
      }
    }

    // 追蹤第一聲之後的峰值和谷底，用來判斷兩聲之間有沒有掉下來
    if (this.pendingOnsetT >= 0 && this.mode === 'detect') {
      if (db > (this.pendingPeak ?? -200)) {
        this.pendingPeak = db;
        this.pendingMin = db;
      } else {
        this.pendingMin = Math.min(this.pendingMin ?? db, db);
      }
    }

    // 兩聲間隔成立後的確認視窗：看第二聲的頻譜和峰值再決定開不開槍
    if (this.confirm && this.mode === 'detect') {
      const c = this.confirm;
      if (db > this.thresholdDb) {
        const bands = this._bands();
        c.n++;
        c.sub += bands.sub;
        c.mid += bands.mid;
        c.pk = Math.max(c.pk ?? -200, db);
      }
      if (now - c.time >= this.confirmWindowS) {
        this.confirm = null;
        const sub = c.n ? c.sub / c.n : 0;
        const mid = c.n ? c.mid / c.n : 1;
        const isKoSound = c.n > 0 && sub >= this.koSubMin;
        const isHiss = c.n > 0 && mid < this.hissMidMax;
        const noValley = c.drop < this.minValleyDropDb;
        const weakSecond = (c.pk ?? -200) < this.thresholdDb + this.secondPeakAboveThrDb;
        (this.log ??= []).push([
          'decide',
          this.koSubMin,
          +now.toFixed(3),
          'sub',
          +sub.toFixed(2),
          'mid',
          +mid.toFixed(2),
          'n',
          c.n,
          'drop',
          +c.drop.toFixed(1),
          'pk',
          +(c.pk ?? -200).toFixed(1),
          'thr',
          +this.thresholdDb.toFixed(1),
        ]);
        if (this.log.length > 200) this.log.shift();
        if (!isKoSound && !isHiss && !weakSecond && !noValley) {
          this.onFire({ time: c.time, gap: c.gap });
        } else {
          this.cooldownUntil = isKoSound ? now + 0.8 : -1;
          this.pendingOnsetT = -1;
        }
      }
    }

    if (this.mode === 'noise') {
      this.calibNoise.push(db);
      if (now - this.calibStartT >= this.calibrationNoiseS) {
        this.noiseDb = this._percentile(this.calibNoise, 0.8);
        this.thresholdDb = this.noiseDb + this.marginAboveNoiseDb;
        this.mode = 'waitShout';
        this.calibStartT = now;
        this.calibPeaks = [];
        this.onCalibration({
          phase: 'shout',
          count: 0,
          total: this.calibrationShouts,
          message: `請對手機喊「ㄅㄧㄤˋ」，共 ${this.calibrationShouts} 次（第 1 次）`,
          noiseDb: this.noiseDb,
        });
      }
    } else if (this.mode === 'waitShout') {
      if (onset && !this.calibShoutSeen) {
        this.calibShoutSeen = true;
        this.calibShoutPeak = db;
        this.calibShoutT = now;
      }
      if (this.calibShoutSeen) {
        this.calibShoutPeak = Math.max(this.calibShoutPeak, db);
        if (!this.inSound && db < this.thresholdDb) {
          if (this.calibQuietSince < 0) this.calibQuietSince = now;
        } else {
          this.calibQuietSince = -1;
        }
        if (now - this.calibShoutT > 0.3 && this.calibQuietSince >= 0 && now - this.calibQuietSince >= this.calibrationGapS) {
          if (this.calibShoutPeak > this.noiseDb + 6) this.calibPeaks.push(this.calibShoutPeak);
          this.calibShoutSeen = false;
          this.calibQuietSince = -1;
          const n = this.calibPeaks.length;
          if (n < this.calibrationShouts) {
            this.calibStartT = now;
            this.onCalibration({
              phase: 'shout',
              count: n,
              total: this.calibrationShouts,
              message: `聽到了（${n}/${this.calibrationShouts}），請再喊一次`,
              noiseDb: this.noiseDb,
            });
          }
        }
      }
      const enough = this.calibPeaks.length >= this.calibrationShouts;
      const timedOut = !this.calibShoutSeen && now - this.calibStartT > this.calibrationShoutTimeoutS;
      if (enough || timedOut) {
        const n = this.calibPeaks.length;
        if (n > 0) {
          // 門檻取峰值的中位數
          const s = [...this.calibPeaks].sort((a, b) => a - b);
          const median = s[Math.floor((s.length - 1) / 2)];
          this.thresholdDb = Math.max(
            this.noiseDb + this.marginAboveNoiseDb * 0.6,
            this.noiseDb + (median - this.noiseDb) * 0.45,
          );
        }
        this.calibrated = n > 0;
        this.mode = 'detect';
        this.pendingOnsetT = -1;
        this.onCalibration({
          phase: 'done',
          ok: n > 0,
          count: n,
          total: this.calibrationShouts,
          peaks: [...this.calibPeaks],
          noiseDb: this.noiseDb,
          thresholdDb: this.thresholdDb,
          message:
            n >= this.calibrationShouts
              ? '校正完成'
              : n > 0
                ? `只聽到 ${n} 次，先用這 ${n} 次校正`
                : '沒聽到喊聲，先用環境噪音設定門檻',
        });
      }
    } else if (this.mode === 'detect') {
      if (!this.inSound && db < this.thresholdDb) {
        // 安靜時慢慢追蹤環境噪音
        this.noiseDb += (db - this.noiseDb) * 0.002;
        const minThr = this.noiseDb + this.marginAboveNoiseDb * 0.6;
        if (this.thresholdDb < minThr) this.thresholdDb = minThr;
      }
      if (onset) this._onOnset(now, db);
      if (this.pendingOnsetT >= 0 && now - this.pendingOnsetT > this.params.shout_double_max_gap_s) {
        this.pendingOnsetT = -1;
      }
    }

    this.prev2Db = this.prevDb;
    this.prevDb = db;
    this.onLevel(db, this.thresholdDb);
  }

  _onOnset(now, db) {
    this.onOnset({ time: now, db, pending: this.pendingOnsetT >= 0 });
    if (now < this.cooldownUntil) return;
    if (this.pendingOnsetT >= 0) {
      const gap = now - this.pendingOnsetT;
      // 判斷下限比設計值再放寬 0.015 秒（0.15 → 0.135）。
      const minGap = this.params.shout_double_min_gap_s - 0.015;
      if (gap >= minGap && gap <= this.params.shout_double_max_gap_s) {
        this.pendingOnsetT = -1;
        this.cooldownUntil = now + this.params.shout_cooldown_s;
        this.confirm = {
          time: now,
          gap,
          n: 0,
          sub: 0,
          mid: 0,
          drop: (this.pendingPeak ?? db) - (this.pendingMin ?? db),
        };
        return;
      }
      if (gap < minGap) return;
    }
    this.pendingOnsetT = now;
    this.pendingPeak = db;
    this.pendingMin = db;
  }

  /** 備用按鈕或空白鍵開槍時呼叫：共用冷卻，並清掉等待中的第一聲。 */
  noteExternalFire() {
    this.cooldownUntil = this._now() + this.params.shout_cooldown_s;
    this.pendingOnsetT = -1;
  }

  /** 80 Hz–8 kHz 之間，450 Hz 以下（sub）和 2 kHz 以下（mid）的能量比例。 */
  _bands() {
    if (!this.analyser || !this.analyser.getFloatFrequencyData) return { sub: 0, mid: 1 };
    if (!this.freq || this.freq.length !== this.analyser.frequencyBinCount) {
      this.freq = new Float32Array(this.analyser.frequencyBinCount);
    }
    this.analyser.getFloatFrequencyData(this.freq);
    const binHz = this.ctx.sampleRate / this.analyser.fftSize;
    let sub = 0;
    let mid = 0;
    let total = 0;
    for (let i = 1; i < this.freq.length; i++) {
      const hz = i * binHz;
      if (hz < 80 || hz > 8000) continue;
      const p = 10 ** (this.freq[i] / 10);
      total += p;
      if (hz < 450) sub += p;
      if (hz < 2000) mid += p;
    }
    return total > 0 ? { sub: sub / total, mid: mid / total } : { sub: 0, mid: 1 };
  }
}
