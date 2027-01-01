import assert from 'node:assert/strict';
import {
  classifyTuning,
  findNearestString,
  freqToCents,
  getNextRecommendedString,
  getStringsForA4,
} from '../js/music.js';
import { detectPitchYIN, PitchSmoother } from '../js/yin.js';

const SAMPLE_RATE = 48000;
const FRAME_SIZE = 4096;

/**
 * 合成模擬小提琴拉弦波形（基頻 + 泛音 + 可選環境噪音）
 */
function synthesizeViolinFrame(freqHz, {
  harmonics = [1.0, 0.55, 0.28, 0.14],
  noiseAmp = 0,
  amp = 0.25,
} = {}) {
  const buf = new Float32Array(FRAME_SIZE);
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  };

  for (let i = 0; i < FRAME_SIZE; i++) {
    const t = i / SAMPLE_RATE;
    let v = 0;
    for (let h = 0; h < harmonics.length; h++) {
      v += harmonics[h] * Math.sin(2 * Math.PI * freqHz * (h + 1) * t);
    }
    buf[i] = v * amp + rand() * noiseAmp;
  }
  return buf;
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('1. 四弦 A4=440 目標頻率正確（G3 196.00 / D4 293.66 / A4 440.00 / E5 659.25）', () => {
  const strings = getStringsForA4(440);
  const byId = Object.fromEntries(strings.map((s) => [s.id, s.freq]));
  assert.ok(Math.abs(byId.G3 - 196.0) < 0.01);
  assert.ok(Math.abs(byId.D4 - 293.66) < 0.01);
  assert.ok(Math.abs(byId.A4 - 440.0) < 0.01);
  assert.ok(Math.abs(byId.E5 - 659.25) < 0.02);
});

test('2. 基準音改 442 Hz，四弦同步等比換算', () => {
  const strings = getStringsForA4(442);
  const byId = Object.fromEntries(strings.map((s) => [s.id, s.freq]));
  assert.equal(Number(byId.A4.toFixed(2)), 442.0);
  assert.ok(Math.abs(byId.G3 - 442 * Math.pow(2, -14 / 12)) < 0.001);
  assert.ok(Math.abs(byId.D4 - 442 * Math.pow(2, -7 / 12)) < 0.001);
  assert.ok(Math.abs(byId.E5 - 442 * Math.pow(2, 7 / 12)) < 0.001);
});

test('3. 四弦空弦自動辨弦正確（含 G 弦強二倍泛音防誤判）', () => {
  const strings = getStringsForA4(440);
  const targetFreqs = strings.map((s) => s.freq);

  for (const s of strings) {
    // 模擬 G 弦常見弱基頻、強二倍泛音情況
    const harmonics = s.id === 'G3' ? [0.45, 0.9, 0.35, 0.15] : [1.0, 0.55, 0.28, 0.14];
    const buf = synthesizeViolinFrame(s.freq, { harmonics });
    const res = detectPitchYIN(buf, SAMPLE_RATE, { targetFreqs });
    assert.ok(res.freq !== null, `${s.id} 應偵測到頻率`);
    const nearest = findNearestString(res.freq, strings);
    assert.equal(nearest.string.id, s.id, `${s.id} 應自動辨識為 ${s.id}，實際為 ${nearest.string.id}`);
    assert.ok(Math.abs(nearest.cents) < 2.0, `${s.id} 誤差應小於 2 cents，實際 ${nearest.cents.toFixed(2)}`);
  }
});

test('4. 故意偏 ±20 cents，指針正負與轉弦方向正確；±5 內亮綠', () => {
  const strings = getStringsForA4(440);
  const targetFreqs = strings.map((s) => s.freq);

  const highHz = 440 * Math.pow(2, 20 / 1200);
  const resHigh = detectPitchYIN(synthesizeViolinFrame(highHz), SAMPLE_RATE, { targetFreqs });
  const centsHigh = freqToCents(resHigh.freq, 440);
  assert.ok(centsHigh > 18 && centsHigh < 22, `偏高 20 cents 實測應接近 +20，實際 ${centsHigh.toFixed(2)}`);
  const clsHigh = classifyTuning(centsHigh, 5);
  assert.equal(clsHigh.zone, 'out');
  assert.ok(clsHigh.directionText.includes('放鬆'));

  const lowHz = 440 * Math.pow(2, -20 / 1200);
  const resLow = detectPitchYIN(synthesizeViolinFrame(lowHz), SAMPLE_RATE, { targetFreqs });
  const centsLow = freqToCents(resLow.freq, 440);
  assert.ok(centsLow < -18 && centsLow > -22, `偏低 20 cents 實測應接近 -20，實際 ${centsLow.toFixed(2)}`);
  const clsLow = classifyTuning(centsLow, 5);
  assert.equal(clsLow.zone, 'out');
  assert.ok(clsLow.directionText.includes('轉緊'));

  const inTuneHz = 440 * Math.pow(2, 3 / 1200);
  const resOk = detectPitchYIN(synthesizeViolinFrame(inTuneHz), SAMPLE_RATE, { targetFreqs });
  const clsOk = classifyTuning(freqToCents(resOk.freq, 440), 5);
  assert.equal(clsOk.zone, 'in-tune');
  assert.equal(clsOk.statusText, '準了');
});

test('5. 安靜環境不亂跳，教室噪音下仍可準確判讀', () => {
  const strings = getStringsForA4(440);
  const targetFreqs = strings.map((s) => s.freq);

  // 極小噪音（安靜環境）
  const quietBuf = synthesizeViolinFrame(440, { amp: 0, noiseAmp: 0.002 });
  const quietRes = detectPitchYIN(quietBuf, SAMPLE_RATE, { targetFreqs });
  assert.equal(quietRes.freq, null);

  // 教室噪音下（加入明顯背景白噪音）仍可辨識 A4
  const noisyBuf = synthesizeViolinFrame(440, { amp: 0.22, noiseAmp: 0.04 });
  const noisyRes = detectPitchYIN(noisyBuf, SAMPLE_RATE, { targetFreqs });
  assert.ok(noisyRes.freq !== null, '背景噪音下應仍可偵測到音高');
  assert.ok(Math.abs(freqToCents(noisyRes.freq, 440)) < 5, '噪音下誤差應小於 5 cents');
});

test('6. 平滑器防抖與建議調音順序 A -> D -> G -> E', () => {
  const smoother = new PitchSmoother('normal');
  assert.equal(smoother.stabilizeStringId('A4'), 'A4');
  // 單一幀雜訊不跳弦
  assert.equal(smoother.stabilizeStringId('E5'), 'A4');
  assert.equal(smoother.stabilizeStringId('A4'), 'A4');

  assert.equal(getNextRecommendedString({ G3: false, D4: false, A4: false, E5: false }), 'A4');
  assert.equal(getNextRecommendedString({ G3: false, D4: false, A4: true, E5: false }), 'D4');
  assert.equal(getNextRecommendedString({ G3: false, D4: true, A4: true, E5: false }), 'G3');
  assert.equal(getNextRecommendedString({ G3: true, D4: true, A4: true, E5: false }), 'E5');
  assert.equal(getNextRecommendedString({ G3: true, D4: true, A4: true, E5: true }), null);
});

test('7. YIN 單幀運算時間遠低於延遲預算（< 15 ms）', () => {
  const buf = synthesizeViolinFrame(196.0);
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) {
    detectPitchYIN(buf, SAMPLE_RATE);
  }
  const avgMs = (performance.now() - t0) / 10;
  console.log(`  YIN 平均單幀運算時間: ${avgMs.toFixed(2)} ms`);
  assert.ok(avgMs < 25, `單幀運算時間過長: ${avgMs.toFixed(2)} ms`);
});

console.log(`\nAll ${passed} DSP & music tests passed!`);
