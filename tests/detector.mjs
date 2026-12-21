// 喊聲偵測的單元測試。不需要瀏覽器和麥克風：
// 用假的 AnalyserNode 餵一段合成的音量曲線，看偵測器會不會開槍。
//
//   node tests/detector.mjs
import { ShoutDetector } from '../src/shout_detector.js';

const HOP = 0.01;
const NOISE_DB = -62;
const SHOUT_DB = -14;
const SAMPLE_RATE = 48000;

/** 頻譜的樣子：人聲（能量在 500–1800 Hz）、低頻悶響（狗的昏迷聲）、高頻嘶嘶聲（煮飯）。 */
const SPECTRA = {
  voice: (hz) => (hz > 500 && hz < 1800 ? -20 : -90),
  thud: (hz) => (hz < 400 ? -20 : -90),
  hiss: (hz) => (hz > 4000 ? -20 : -90),
};

/**
 * 建一個接上假麥克風的偵測器。
 * sounds: [{ at, len, db?, kind? }]，時間單位是秒。
 */
function simulate(sounds, { until, externalFireAt, calibrate, skipAt } = {}) {
  const fires = [];
  const calibration = [];
  const det = new ShoutDetector({
    onFire: (e) => fires.push(+e.time.toFixed(3)),
    onCalibration: (e) => calibration.push(e),
  });
  let now = 0;
  const current = () => sounds.find((s) => now >= s.at - 1e-9 && now < s.at + s.len - 1e-9);
  det.ctx = {
    get currentTime() {
      return now;
    },
    sampleRate: SAMPLE_RATE,
  };
  det.analyser = {
    fftSize: 1024,
    frequencyBinCount: 512,
    getFloatTimeDomainData(buf) {
      const s = current();
      const amp = 10 ** ((s ? (s.db ?? SHOUT_DB) : NOISE_DB) / 20);
      // 均方根剛好是 amp 的方波
      for (let i = 0; i < buf.length; i++) buf[i] = i % 2 ? amp : -amp;
    },
    getFloatFrequencyData(arr) {
      const s = current();
      const shape = SPECTRA[s?.kind ?? 'voice'];
      const binHz = SAMPLE_RATE / 1024;
      for (let i = 0; i < arr.length; i++) arr[i] = s ? shape(i * binHz) : -100;
    },
  };
  det.buf = new Float32Array(1024);
  det.running = true;
  if (calibrate) {
    det.beginCalibration();
  } else {
    // 不校正，直接用固定門檻偵測
    det.noiseDb = NOISE_DB;
    det.thresholdDb = NOISE_DB + det.marginAboveNoiseDb;
    det.mode = 'detect';
  }

  const end = until ?? Math.max(...sounds.map((s) => s.at + s.len)) + 1;
  let externalDone = false;
  let skipped = false;
  for (let i = 0; i * HOP < end; i++) {
    now = i * HOP;
    if (skipAt !== undefined && !skipped && now >= skipAt) {
      det.skipCalibration();
      skipped = true;
    }
    if (externalFireAt !== undefined && !externalDone && now >= externalFireAt) {
      det.noteExternalFire();
      externalDone = true;
    }
    det._tick();
  }
  fires.calibration = calibration;
  fires.mode = det.mode;
  return fires;
}

/** 兩聲短促的喊聲，第二聲在第一聲開始後 gap 秒。 */
const pair = (at, gap, len = 0.07) => [
  { at, len },
  { at: at + gap, len },
];

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? '  — ' + detail : ''}`);
  if (!ok) failed++;
}

console.log('喊聲偵測');
for (const gap of [0.15, 0.2, 0.35, 0.5, 0.8]) {
  const fires = simulate(pair(1, gap));
  check(`兩聲間隔 ${gap} 秒會開槍`, fires.length === 1, `開槍 ${fires.length} 次`);
}
{
  const fires = simulate(pair(1, 0.14));
  check('間隔 0.14 秒（放寬後的下限 0.135 以上）會開槍', fires.length === 1, `開槍 ${fires.length} 次`);
}
for (const gap of [0.1, 0.12]) {
  const fires = simulate(pair(1, gap, 0.05));
  check(`間隔 ${gap} 秒太近，不開槍`, fires.length === 0, `開槍 ${fires.length} 次`);
}
for (const gap of [0.9, 1.5]) {
  const fires = simulate(pair(1, gap));
  check(`間隔 ${gap} 秒太遠，不開槍`, fires.length === 0, `開槍 ${fires.length} 次`);
}
check('只喊一聲不開槍', simulate([{ at: 1, len: 0.07 }]).length === 0);
check('一段 0.5 秒的長聲不開槍', simulate([{ at: 1, len: 0.5 }]).length === 0);
check('一段 2 秒的持續聲音不開槍', simulate([{ at: 1, len: 2 }]).length === 0);
{
  // 連喊四聲（兩組）：第二組落在 0.6 秒冷卻內，只算一槍
  const fires = simulate([...pair(1, 0.2), ...pair(1.4, 0.2)]);
  check('冷卻 0.6 秒內不重複開槍', fires.length === 1, `開槍 ${fires.length} 次`);
}
{
  const fires = simulate([...pair(1, 0.2), ...pair(2.2, 0.2)]);
  check('過了冷卻可以再開一槍', fires.length === 2, `開槍 ${fires.length} 次`);
}
{
  // 按了備用按鈕之後 0.6 秒內喊，也不算
  const fires = simulate(pair(1.2, 0.2), { externalFireAt: 1.0 });
  check('按鈕開槍後的冷卻內，喊聲不開槍', fires.length === 0, `開槍 ${fires.length} 次`);
}
{
  const sounds = pair(1, 0.3);
  sounds[1].kind = 'thud';
  check('第二聲是低頻悶響（狗的昏迷聲）不開槍', simulate(sounds).length === 0);
}
{
  const sounds = pair(1, 0.3);
  sounds[1].kind = 'hiss';
  check('第二聲是高頻嘶嘶聲（煮飯聲）不開槍', simulate(sounds).length === 0);
}
{
  const sounds = pair(1, 0.3);
  sounds[1].db = -47; // 只比門檻高 3 dB
  check('第二聲太小聲不開槍', simulate(sounds).length === 0);
}
check('安靜的時候不開槍', simulate([], { until: 3 }).length === 0);

console.log('校正');
{
  // 先安靜 1.5 秒量噪音，再喊三次
  const shouts = [2, 3.2, 4.4].map((at) => ({ at, len: 0.12 }));
  const r = simulate([...shouts, ...pair(6.5, 0.25)], { calibrate: true });
  const done = r.calibration.find((e) => e.phase === 'done');
  check('喊三次後校正完成', !!done && done.ok && done.count === 3, done ? done.message : '沒有完成');
  check('校正用的喊聲不會開槍，校正完的兩聲會', r.length === 1 && r[0] > 6, `開槍時間 ${JSON.stringify([...r])}`);
}
{
  const shouts = [2, 3.2].map((at) => ({ at, len: 0.12 }));
  const r = simulate(shouts, { calibrate: true, until: 6 });
  check('只喊兩次還不算校正完成', r.mode === 'waitShout' && !r.calibration.some((e) => e.phase === 'done'), `mode=${r.mode}`);
}
{
  // 喊了一次就按「跳過校正」：之後的喊聲要當成開槍，不能再被當成校正
  const r = simulate([{ at: 2, len: 0.12 }, ...pair(3.5, 0.25)], { calibrate: true, skipAt: 2.8 });
  check('跳過校正後直接進入偵測', r.mode === 'detect' && r.length === 1, `mode=${r.mode}，開槍 ${r.length} 次`);
}

console.log(failed ? `\n${failed} 項沒過` : '\n全部通過');
process.exit(failed ? 1 : 0);
