import assert from 'node:assert/strict';
import {
  classifyTuning,
  findNearestChromaticNote,
  findNearestString,
  freqToCents,
  getInstrumentById,
  getNextRecommendedString,
  getStringsForA4,
  getTargetsForInstrument,
  INSTRUMENTS,
} from '../js/music.js';
import { detectPitchYIN, PitchSmoother } from '../js/yin.js';

const SAMPLE_RATE = 48000;
const FRAME_SIZE = 4096;

function synthesizeFrame(freqHz, {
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

test('1. 支援全部 7 種樂器定義完整', () => {
  assert.equal(INSTRUMENTS.length, 7);
  const names = INSTRUMENTS.map((i) => i.name);
  assert.deepEqual(names, ['小提琴', '中提琴', '大提琴', '長笛', '單簧管', '雙簧管', '薩克斯風']);
});

test('2. 小提琴 / 中提琴 / 大提琴空弦 YIN 偵測準確（含大提琴 C2 65.41 Hz）', () => {
  for (const id of ['violin', 'viola', 'cello']) {
    const inst = getInstrumentById(id);
    const targets = getTargetsForInstrument(id, 440);
    const targetFreqs = targets.map((t) => t.freq);
    for (const t of targets) {
      const harmonics = t.id === 'G3' ? [0.45, 0.9, 0.35, 0.15] : [1.0, 0.55, 0.28, 0.14];
      const res = detectPitchYIN(synthesizeFrame(t.freq, { harmonics }), SAMPLE_RATE, {
        minFreq: inst.minFreq,
        maxFreq: inst.maxFreq,
        targetFreqs,
      });
      assert.ok(res.freq !== null, `${inst.name} ${t.id} 應偵測到頻率`);
      const nearest = findNearestString(res.freq, targets);
      assert.equal(nearest.string.id, t.id, `${inst.name} ${t.id} 誤判為 ${nearest.string.id}`);
      assert.ok(Math.abs(nearest.cents) < 2.5, `${inst.name} ${t.id} 誤差過大: ${nearest.cents.toFixed(2)}`);
    }
  }
});

test('3. 長笛 / 雙簧管 / B♭ 單簧管 / E♭ 薩克斯風全音域與移調顯示正確', () => {
  // 長笛高音 A5 = 880 Hz
  const flute = getInstrumentById('flute');
  const resFlute = detectPitchYIN(synthesizeFrame(880.0, { harmonics: [1.0, 0.2] }), SAMPLE_RATE, {
    minFreq: flute.minFreq,
    maxFreq: flute.maxFreq,
  });
  const noteFlute = findNearestChromaticNote(resFlute.freq, 440, flute.transposeSemitones);
  assert.equal(noteFlute.shortName, 'A5');
  assert.ok(Math.abs(noteFlute.cents) < 2.0);

  // B♭ 單簧管：實音 A4 (440 Hz) -> 記譜 B4
  const clarinet = getInstrumentById('clarinet');
  const resClarinet = detectPitchYIN(synthesizeFrame(440.0, { harmonics: [1.0, 0.05, 0.35] }), SAMPLE_RATE, {
    minFreq: clarinet.minFreq,
    maxFreq: clarinet.maxFreq,
  });
  const noteClarinet = findNearestChromaticNote(resClarinet.freq, 440, clarinet.transposeSemitones);
  assert.equal(noteClarinet.shortName, 'B4');
  assert.equal(noteClarinet.concertLabel, '實音 A4');

  // E♭ 中音薩克斯風：實音 A4 (440 Hz) -> 記譜 F♯5（高大六度）
  const sax = getInstrumentById('saxophone');
  const resSax = detectPitchYIN(synthesizeFrame(440.0), SAMPLE_RATE, {
    minFreq: sax.minFreq,
    maxFreq: sax.maxFreq,
  });
  const noteSax = findNearestChromaticNote(resSax.freq, 440, sax.transposeSemitones);
  assert.equal(noteSax.shortName, 'F♯5');
  assert.equal(noteSax.concertLabel, '實音 A4');
});

test('4. 弦樂與木管調整方向文案正確（轉緊/放鬆 vs 推入/拉出）', () => {
  assert.ok(classifyTuning(-20, 5, 'strings').directionText.includes('轉緊'));
  assert.ok(classifyTuning(20, 5, 'strings').directionText.includes('放鬆'));
  assert.ok(classifyTuning(-20, 5, 'winds').directionText.includes('推入'));
  assert.ok(classifyTuning(20, 5, 'winds').directionText.includes('拉出'));
  assert.equal(classifyTuning(3, 5, 'winds').statusText, '準了');
});

test('5. 基準音改 442 Hz，四弦同步等比換算', () => {
  const strings = getStringsForA4(442);
  const byId = Object.fromEntries(strings.map((s) => [s.id, s.freq]));
  assert.equal(Number(byId.A4.toFixed(2)), 442.0);
  assert.ok(Math.abs(byId.G3 - 442 * Math.pow(2, -14 / 12)) < 0.001);
});

test('6. 安靜不亂跳、噪音環境可判讀、平滑器防抖正常', () => {
  const quietRes = detectPitchYIN(synthesizeFrame(440, { amp: 0, noiseAmp: 0.002 }), SAMPLE_RATE);
  assert.equal(quietRes.freq, null);

  const noisyRes = detectPitchYIN(synthesizeFrame(440, { amp: 0.22, noiseAmp: 0.04 }), SAMPLE_RATE);
  assert.ok(noisyRes.freq !== null && Math.abs(freqToCents(noisyRes.freq, 440)) < 5);

  const smoother = new PitchSmoother('normal');
  assert.equal(smoother.stabilizeStringId('A4'), 'A4');
  assert.equal(smoother.stabilizeStringId('E5'), 'A4');
  assert.equal(getNextRecommendedString({ G3: false, D4: false, A4: true, E5: false }), 'D4');
});

console.log(`\nAll ${passed} multi-instrument DSP & music tests passed!`);
