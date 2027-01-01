/**
 * 多樂器音高、移調與頻率運算模組
 * 支援 7 種樂器：
 * - 弦樂（四弦空弦）：小提琴、中提琴、大提琴
 * - 木管（十二平均律＋常用對音）：長笛、單簧管（B♭）、雙簧管、薩克斯風（E♭ 中音）
 */

export const A4_MIN = 415;
export const A4_MAX = 466;
export const A4_DEFAULT = 440;
export const A4_PRESETS = [440, 442, 443];

export const DEFAULT_INSTRUMENT_ID = 'violin';

const NOTE_NAMES_FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/**
 * 7 種支援樂器完整定義
 * transposeSemitones：記譜音高於實音的半音數（0 = C 調實音樂器；+2 = B♭ 單簧管；+9 = E♭ 中音薩克斯風）
 */
export const INSTRUMENTS = [
  {
    id: 'violin',
    name: '小提琴',
    family: 'strings',
    familyLabel: '弦樂器',
    keyLabel: 'C 調 · 四弦',
    summary: 'G3 · D4 · A4 · E5',
    mode: 'targets', // 自動模式優先配對 4 條空弦
    transposeSemitones: 0,
    minFreq: 150,
    maxFreq: 800,
    timbre: 'string',
    tuningOrder: ['A4', 'D4', 'G3', 'E5'],
    orderLabel: 'A → D → G → E',
    targets: [
      { id: 'G3', shortName: 'G', label: 'G3', subLabel: '4弦', semitonesFromA4: -14 },
      { id: 'D4', shortName: 'D', label: 'D4', subLabel: '3弦', semitonesFromA4: -7 },
      { id: 'A4', shortName: 'A', label: 'A4', subLabel: '2弦', semitonesFromA4: 0 },
      { id: 'E5', shortName: 'E', label: 'E5', subLabel: '1弦', semitonesFromA4: 7 },
    ],
  },
  {
    id: 'viola',
    name: '中提琴',
    family: 'strings',
    familyLabel: '弦樂器',
    keyLabel: 'C 調 · 四弦',
    summary: 'C3 · G3 · D4 · A4',
    mode: 'targets',
    transposeSemitones: 0,
    minFreq: 100,
    maxFreq: 600,
    timbre: 'string',
    tuningOrder: ['A4', 'D4', 'G3', 'C3'],
    orderLabel: 'A → D → G → C',
    targets: [
      { id: 'C3', shortName: 'C', label: 'C3', subLabel: '4弦', semitonesFromA4: -21 },
      { id: 'G3', shortName: 'G', label: 'G3', subLabel: '3弦', semitonesFromA4: -14 },
      { id: 'D4', shortName: 'D', label: 'D4', subLabel: '2弦', semitonesFromA4: -7 },
      { id: 'A4', shortName: 'A', label: 'A4', subLabel: '1弦', semitonesFromA4: 0 },
    ],
  },
  {
    id: 'cello',
    name: '大提琴',
    family: 'strings',
    familyLabel: '弦樂器',
    keyLabel: 'C 調 · 四弦',
    summary: 'C2 · G2 · D3 · A3',
    mode: 'targets',
    transposeSemitones: 0,
    minFreq: 55,
    maxFreq: 350,
    timbre: 'cello',
    tuningOrder: ['A3', 'D3', 'G2', 'C2'],
    orderLabel: 'A → D → G → C',
    targets: [
      { id: 'C2', shortName: 'C', label: 'C2', subLabel: '4弦', semitonesFromA4: -33 },
      { id: 'G2', shortName: 'G', label: 'G2', subLabel: '3弦', semitonesFromA4: -26 },
      { id: 'D3', shortName: 'D', label: 'D3', subLabel: '2弦', semitonesFromA4: -19 },
      { id: 'A3', shortName: 'A', label: 'A3', subLabel: '1弦', semitonesFromA4: -12 },
    ],
  },
  {
    id: 'flute',
    name: '長笛',
    family: 'winds',
    familyLabel: '木管樂器',
    keyLabel: 'C 調 · 十二平均律',
    summary: '常用對音 A4 · B♭4 · C5 · A5',
    mode: 'chromatic',
    transposeSemitones: 0,
    minFreq: 230,
    maxFreq: 2150,
    timbre: 'flute',
    tuningOrder: ['A4', 'Bb4', 'C5', 'A5'],
    orderLabel: 'A4 → B♭4 → C5 → A5',
    targets: [
      { id: 'A4', shortName: 'A4', label: 'A4', subLabel: '基準', semitonesFromA4: 0 },
      { id: 'Bb4', shortName: 'B♭4', label: 'B♭4', subLabel: '管樂', semitonesFromA4: 1 },
      { id: 'C5', shortName: 'C5', label: 'C5', subLabel: '中音', semitonesFromA4: 3 },
      { id: 'A5', shortName: 'A5', label: 'A5', subLabel: '八度', semitonesFromA4: 12 },
    ],
  },
  {
    id: 'clarinet',
    name: '單簧管',
    family: 'winds',
    familyLabel: '木管樂器',
    keyLabel: 'B♭ 調移調 · 記譜／實音',
    summary: '記譜 G4 · B4 · C5 · G5',
    mode: 'chromatic',
    transposeSemitones: 2, // 記譜比實音高大二度（+2 半音）
    minFreq: 130,
    maxFreq: 1600,
    timbre: 'clarinet',
    tuningOrder: ['B4_A4', 'C5_Bb4', 'G4_F4', 'G5_F5'],
    orderLabel: 'B4(實A4) → C5(實B♭4)',
    targets: [
      { id: 'G4_F4', shortName: 'G4', label: '記譜 G4', concertLabel: '實音 F4', subLabel: '實 F4', semitonesFromA4: -4 },
      { id: 'B4_A4', shortName: 'B4', label: '記譜 B4', concertLabel: '實音 A4', subLabel: '實 A4', semitonesFromA4: 0 },
      { id: 'C5_Bb4', shortName: 'C5', label: '記譜 C5', concertLabel: '實音 B♭4', subLabel: '實 B♭4', semitonesFromA4: 1 },
      { id: 'G5_F5', shortName: 'G5', label: '記譜 G5', concertLabel: '實音 F5', subLabel: '實 F5', semitonesFromA4: 8 },
    ],
  },
  {
    id: 'oboe',
    name: '雙簧管',
    family: 'winds',
    familyLabel: '木管樂器',
    keyLabel: 'C 調 · 十二平均律',
    summary: '常用對音 F4 · A4 · B♭4 · C5',
    mode: 'chromatic',
    transposeSemitones: 0,
    minFreq: 210,
    maxFreq: 1650,
    timbre: 'oboe',
    tuningOrder: ['A4', 'Bb4', 'F4', 'C5'],
    orderLabel: 'A4 → B♭4 → F4 → C5',
    targets: [
      { id: 'F4', shortName: 'F4', label: 'F4', subLabel: '中低', semitonesFromA4: -4 },
      { id: 'A4', shortName: 'A4', label: 'A4', subLabel: '基準', semitonesFromA4: 0 },
      { id: 'Bb4', shortName: 'B♭4', label: 'B♭4', subLabel: '管樂', semitonesFromA4: 1 },
      { id: 'C5', shortName: 'C5', label: 'C5', subLabel: '中高', semitonesFromA4: 3 },
    ],
  },
  {
    id: 'saxophone',
    name: '薩克斯風',
    family: 'winds',
    familyLabel: '木管樂器',
    keyLabel: 'E♭ 中音移調 · 記譜／實音',
    summary: '記譜 F♯4 · G4 · F♯5 · G5',
    mode: 'chromatic',
    transposeSemitones: 9, // E♭ 中音薩克斯風：記譜比實音高大六度（+9 半音）
    minFreq: 125,
    maxFreq: 1150,
    timbre: 'sax',
    tuningOrder: ['Fs5_A4', 'G5_Bb4', 'Fs4_A3', 'G4_Bb3'],
    orderLabel: 'F♯5(實A4) → G5(實B♭4)',
    targets: [
      { id: 'Fs4_A3', shortName: 'F♯4', label: '記譜 F♯4', concertLabel: '實音 A3', subLabel: '實 A3', semitonesFromA4: -12 },
      { id: 'G4_Bb3', shortName: 'G4', label: '記譜 G4', concertLabel: '實音 B♭3', subLabel: '實 B♭3', semitonesFromA4: -11 },
      { id: 'Fs5_A4', shortName: 'F♯5', label: '記譜 F♯5', concertLabel: '實音 A4', subLabel: '實 A4', semitonesFromA4: 0 },
      { id: 'G5_Bb4', shortName: 'G5', label: '記譜 G5', concertLabel: '實音 B♭4', subLabel: '實 B♭4', semitonesFromA4: 1 },
    ],
  },
];

export const BASE_STRINGS = INSTRUMENTS[0].targets;
export const TUNING_ORDER = INSTRUMENTS[0].tuningOrder;

export function getInstrumentById(id) {
  return INSTRUMENTS.find((inst) => inst.id === id) || INSTRUMENTS[0];
}

/**
 * 依基準 A4 頻率與半音差計算等比目標頻率
 * f = A4 * 2^(semitones / 12)
 */
export function getStringFrequency(semitonesFromA4, a4Hz = A4_DEFAULT) {
  return a4Hz * Math.pow(2, semitonesFromA4 / 12);
}

/**
 * 取得指定樂器在目前基準 A4 下的 4 個常用對音／空弦目標
 */
export function getTargetsForInstrument(instrumentId = DEFAULT_INSTRUMENT_ID, a4Hz = A4_DEFAULT) {
  const inst = getInstrumentById(instrumentId);
  const clampedA4 = Math.min(A4_MAX, Math.max(A4_MIN, Math.round(a4Hz)));
  return inst.targets.map((t) => ({
    ...t,
    freq: getStringFrequency(t.semitonesFromA4, clampedA4),
  }));
}

/**
 * 保留相容函式：取得小提琴四弦頻率
 */
export function getStringsForA4(a4Hz = A4_DEFAULT) {
  return getTargetsForInstrument('violin', a4Hz);
}

/**
 * 計算偏差 cents：1200 * log2(measuredHz / targetHz)
 */
export function freqToCents(measuredHz, targetHz) {
  if (!measuredHz || !targetHz || measuredHz <= 0 || targetHz <= 0) return 0;
  return 1200 * Math.log2(measuredHz / targetHz);
}

/**
 * MIDI 編號轉音名（A4 = 69）
 */
export function midiToNoteName(midi) {
  const noteIdx = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES_FLAT[noteIdx]}${octave}`;
}

/**
 * 十二平均律自動辨音（適用木管樂器：長笛、單簧管、雙簧管、薩克斯風）
 * 若為移調樂器，同時回傳記譜音名與實音音名
 */
export function findNearestChromaticNote(measuredHz, a4Hz = A4_DEFAULT, transposeSemitones = 0) {
  if (!measuredHz || measuredHz <= 0) return null;
  const semitonesFromA4 = 12 * Math.log2(measuredHz / a4Hz);
  const nearestSemitone = Math.round(semitonesFromA4);
  const targetHz = getStringFrequency(nearestSemitone, a4Hz);
  const cents = freqToCents(measuredHz, targetHz);

  const concertMidi = 69 + nearestSemitone;
  const writtenMidi = concertMidi + transposeSemitones;
  const concertName = midiToNoteName(concertMidi);
  const writtenName = midiToNoteName(writtenMidi);

  return {
    id: `midi_${concertMidi}`,
    semitonesFromA4: nearestSemitone,
    shortName: writtenName,
    label: transposeSemitones !== 0 ? writtenName : concertName,
    concertLabel: transposeSemitones !== 0 ? `實音 ${concertName}` : null,
    freq: targetHz,
    cents,
  };
}

/**
 * 自動辨弦／目標：找出 cents 距離最近的目標
 */
export function findNearestString(measuredHz, targets) {
  if (!measuredHz || !targets || targets.length === 0) return null;
  let best = targets[0];
  let bestAbsCents = Infinity;
  let bestCents = 0;

  for (const s of targets) {
    const cents = freqToCents(measuredHz, s.freq);
    const absCents = Math.abs(cents);
    if (absCents < bestAbsCents) {
      bestAbsCents = absCents;
      bestCents = cents;
      best = s;
    }
  }

  return { string: best, cents: bestCents };
}

/**
 * 取得建議調音順序中的下一個未調準目標
 */
export function getNextRecommendedString(tunedMap, order = TUNING_ORDER) {
  for (const id of order) {
    if (!tunedMap[id]) return id;
  }
  return null;
}

/**
 * 依偏差 cents、準度門檻與樂器類型（弦樂／木管）回傳狀態與調整指引
 */
export function classifyTuning(cents, toleranceCents = 5, family = 'strings') {
  const closeThreshold = Math.max(15, toleranceCents + 10);
  const absCents = Math.abs(cents);
  const isWind = family === 'winds';

  if (absCents <= toleranceCents) {
    return {
      zone: 'in-tune',
      statusText: '準了',
      directionText: isWind ? '音準剛好，保持氣息穩定' : '音準剛好，保持這個張力',
      arrow: 'ok',
    };
  }

  if (cents < 0) {
    if (absCents <= closeThreshold) {
      return {
        zone: 'close',
        statusText: '略偏低',
        directionText: isWind ? '微推調音管（略微推入）' : '微調轉緊（順時針微轉）',
        arrow: 'up',
      };
    }
    return {
      zone: 'out',
      statusText: '偏低',
      directionText: isWind ? '推入吹口／調音管' : '轉緊弦鈕（往上調高）',
      arrow: 'up',
    };
  }

  if (absCents <= closeThreshold) {
    return {
      zone: 'close',
      statusText: '略偏高',
      directionText: isWind ? '微拉調音管（略微拉出）' : '微調放鬆（逆時針微轉）',
      arrow: 'down',
    };
  }
  return {
    zone: 'out',
    statusText: '偏高',
    directionText: isWind ? '拉出吹口／調音管' : '放鬆弦鈕（往下調低）',
    arrow: 'down',
  };
}

/**
 * 格式化帶正負號的整數 cents 字串
 */
export function formatCents(cents) {
  const rounded = Math.round(cents);
  if (rounded === 0) return '0';
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}
