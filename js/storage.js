/**
 * 設定值 localStorage 儲存模組
 */

import { DEFAULT_INSTRUMENT_ID, INSTRUMENTS } from './music.js';

const STORAGE_KEY = 'violin_tuner_pwa_settings_v1';
const VALID_INSTRUMENT_IDS = new Set(INSTRUMENTS.map((i) => i.id));

export const DEFAULT_SETTINGS = {
  instrumentId: DEFAULT_INSTRUMENT_ID,
  a4Hz: 440,
  toleranceCents: 5,
  sensitivity: 'normal', // 'stable' | 'normal' | 'fast'
  vibrate: true,
  theme: 'dark', // 'dark'（古典深木預設） | 'light'（象牙淺色）
  refMode: '3s', // '3s' | 'continuous'
  refVolume: 0.65,
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      instrumentId: VALID_INSTRUMENT_IDS.has(parsed.instrumentId)
        ? parsed.instrumentId
        : DEFAULT_SETTINGS.instrumentId,
      a4Hz: clampInt(parsed.a4Hz, 415, 466, DEFAULT_SETTINGS.a4Hz),
      toleranceCents: [3, 5, 8, 10].includes(Number(parsed.toleranceCents))
        ? Number(parsed.toleranceCents)
        : DEFAULT_SETTINGS.toleranceCents,
      sensitivity: ['stable', 'normal', 'fast'].includes(parsed.sensitivity)
        ? parsed.sensitivity
        : DEFAULT_SETTINGS.sensitivity,
      vibrate: typeof parsed.vibrate === 'boolean' ? parsed.vibrate : DEFAULT_SETTINGS.vibrate,
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      refMode: parsed.refMode === 'continuous' ? 'continuous' : '3s',
      refVolume: clampFloat(parsed.refVolume, 0.1, 1.0, DEFAULT_SETTINGS.refVolume),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 隱私瀏覽或配額限制時靜默略過
  }
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function clampFloat(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
