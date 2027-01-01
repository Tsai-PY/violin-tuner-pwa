/**
 * 小提琴四弦音高與頻率運算模組
 * 標準定弦（A4 = 440 Hz）：G3 (196.00), D4 (293.66), A4 (440.00), E5 (659.25)
 */

export const A4_MIN = 415;
export const A4_MAX = 466;
export const A4_DEFAULT = 440;
export const A4_PRESETS = [440, 442, 443];

export const BASE_STRINGS = [
  { id: 'G3', shortName: 'G', label: 'G3', stringNumber: 4, thickness: '最粗', semitonesFromA4: -14, colorToken: 'g' },
  { id: 'D4', shortName: 'D', label: 'D4', stringNumber: 3, thickness: '次粗', semitonesFromA4: -7,  colorToken: 'd' },
  { id: 'A4', shortName: 'A', label: 'A4', stringNumber: 2, thickness: '基準弦', semitonesFromA4: 0, colorToken: 'a' },
  { id: 'E5', shortName: 'E', label: 'E5', stringNumber: 1, thickness: '最細', semitonesFromA4: 7,  colorToken: 'e' },
];

// 建議調音順序：A -> D -> G -> E（先定 A，再以五度關係往下、往上）
export const TUNING_ORDER = ['A4', 'D4', 'G3', 'E5'];

/**
 * 依基準 A4 頻率與半音差計算等比目標頻率
 * f = A4 * 2^(semitones / 12)
 */
export function getStringFrequency(semitonesFromA4, a4Hz = A4_DEFAULT) {
  return a4Hz * Math.pow(2, semitonesFromA4 / 12);
}

/**
 * 取得目前基準 A 下四弦完整資訊
 */
export function getStringsForA4(a4Hz = A4_DEFAULT) {
  const clampedA4 = Math.min(A4_MAX, Math.max(A4_MIN, Math.round(a4Hz)));
  return BASE_STRINGS.map((s) => ({
    ...s,
    freq: getStringFrequency(s.semitonesFromA4, clampedA4),
  }));
}

/**
 * 計算偏差 cents：1200 * log2(measuredHz / targetHz)
 */
export function freqToCents(measuredHz, targetHz) {
  if (!measuredHz || !targetHz || measuredHz <= 0 || targetHz <= 0) return 0;
  return 1200 * Math.log2(measuredHz / targetHz);
}

/**
 * 自動辨弦：找出 cents 距離最近的空弦
 */
export function findNearestString(measuredHz, strings) {
  if (!measuredHz || !strings || strings.length === 0) return null;
  let best = strings[0];
  let bestAbsCents = Infinity;
  let bestCents = 0;

  for (const s of strings) {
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
 * 取得建議調音順序（A -> D -> G -> E）中的下一條未調準弦
 */
export function getNextRecommendedString(tunedMap) {
  for (const id of TUNING_ORDER) {
    if (!tunedMap[id]) return id;
  }
  return null;
}

/**
 * 依偏差 cents 與準度門檻回傳調音狀態與操作指引
 * 預設：±tolerance 內為準（綠），±15 內接近（黃），超過 15 明顯偏（紅）
 */
export function classifyTuning(cents, toleranceCents = 5) {
  const closeThreshold = Math.max(15, toleranceCents + 10);
  const absCents = Math.abs(cents);

  if (absCents <= toleranceCents) {
    return {
      zone: 'in-tune',
      statusText: '準了',
      directionText: '音準剛好，保持這個張力',
      arrow: 'ok',
    };
  }

  if (cents < 0) {
    if (absCents <= closeThreshold) {
      return {
        zone: 'close',
        statusText: '略偏低',
        directionText: '微調轉緊（順時針微轉）',
        arrow: 'up',
      };
    }
    return {
      zone: 'out',
      statusText: '偏低',
      directionText: '轉緊弦鈕（往上調高）',
      arrow: 'up',
    };
  }

  if (absCents <= closeThreshold) {
    return {
      zone: 'close',
      statusText: '略偏高',
      directionText: '微調放鬆（逆時針微轉）',
      arrow: 'down',
    };
  }
  return {
    zone: 'out',
    statusText: '偏高',
    directionText: '放鬆弦鈕（往下調低）',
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
