/**
 * 樂器調音器 PWA 主控制模組
 * 支援 7 種樂器：小提琴、中提琴、大提琴、長笛、單簧管、雙簧管、薩克斯風
 */

import {
  A4_MAX,
  A4_MIN,
  classifyTuning,
  findNearestChromaticNote,
  findNearestString,
  formatCents,
  freqToCents,
  getInstrumentById,
  getNextRecommendedString,
  getTargetsForInstrument,
  INSTRUMENTS,
} from './music.js';
import { detectPitchYIN, PitchSmoother } from './yin.js';
import { loadSettings, saveSettings } from './storage.js';
import { AudioEngine } from './audio-engine.js';

// ============================================================================
// 狀態管理
// ============================================================================
const settings = loadSettings();
const audioEngine = new AudioEngine();
const smoother = new PitchSmoother(settings.sensitivity);

const initialInstrument = getInstrumentById(settings.instrumentId);

const state = {
  instrument: initialInstrument,
  targets: getTargetsForInstrument(initialInstrument.id, settings.a4Hz),
  lockedTargetId: null, // null = 自動辨識；string id = 手動鎖定某目標音
  activeTargetId: initialInstrument.tuningOrder[0],
  tunedMap: createEmptyTunedMap(initialInstrument),
  inTuneSince: null,
  lastVibratedKey: null,
  lastGoodFrameAt: 0,
  rafId: null,
  lastRenderAt: 0,
  deferredInstallPrompt: null,
  waitingWorker: null,
};

function createEmptyTunedMap(inst) {
  const map = {};
  for (const t of inst.targets) {
    map[t.id] = false;
  }
  return map;
}

// ============================================================================
// DOM 參照
// ============================================================================
const $ = (id) => document.getElementById(id);

const dom = {
  metaThemeColor: $('meta-theme-color'),
  swUpdateBanner: $('sw-update-banner'),
  btnSwUpdate: $('btn-sw-update'),
  headerInstrumentName: $('header-instrument-name'),
  headerA4Label: $('header-a4-label'),
  deckInstrumentName: $('deck-instrument-name'),
  deckInstrumentMeta: $('deck-instrument-meta'),
  deckA4Value: $('deck-a4-value'),

  micStatusPill: $('mic-status-pill'),
  micStatusText: $('mic-status-text'),
  modeBadge: $('mode-badge'),
  nextHintInline: $('next-hint-inline'),

  micErrorBox: $('mic-error-box'),
  micErrorTitle: $('mic-error-title'),
  micErrorDesc: $('mic-error-desc'),

  noteReadoutHeader: $('note-readout-header'),
  displayNote: $('display-note'),
  displayTargetHz: $('display-target-hz'),
  displayStatusWord: $('display-status-word'),

  gaugeContainer: $('gauge-container'),
  gaugeTicks: $('gauge-ticks'),
  gaugeCloseArc: $('gauge-close-arc'),
  gaugeOkArc: $('gauge-ok-arc'),
  gaugeNeedleGroup: $('gauge-needle-group'),

  colorbarMarker: $('colorbar-marker'),
  colorbarLowLabel: $('colorbar-low-label'),
  colorbarHighLabel: $('colorbar-high-label'),

  metricsStrip: $('metrics-strip'),
  displayMeasuredHz: $('display-measured-hz'),
  displayCents: $('display-cents'),
  displayDirection: $('display-direction'),

  stringsBar: $('strings-bar'),
  progressSectionTitle: $('progress-section-title'),
  progressSummary: $('progress-summary'),
  progressChips: $('progress-chips'),
  refStringButtons: $('ref-string-buttons'),

  btnToggleMic: $('btn-toggle-mic'),
  btnToggleMicLabel: $('btn-toggle-mic-label'),
  iconMicOn: $('icon-mic-on'),
  iconMicStop: $('icon-mic-stop'),

  btnPlayCurrentRef: $('btn-play-current-ref'),
  btnPlayRefLabel: $('btn-play-ref-label'),

  refVolumeSlider: $('ref-volume-slider'),
  refVolumeLabel: $('ref-volume-label'),
  refFallbackNotice: $('ref-fallback-notice'),

  btnInstallPwa: $('btn-install-pwa'),

  // Dialogs
  instrumentDialog: $('instrument-dialog'),
  instrumentGridStrings: $('instrument-grid-strings'),
  instrumentGridWinds: $('instrument-grid-winds'),
  settingsDialog: $('settings-dialog'),
  guideDialog: $('guide-dialog'),
  micHelpDialog: $('mic-help-dialog'),
  iosInstallDialog: $('ios-install-dialog'),

  settingA4Range: $('setting-a4-range'),
  settingA4Input: $('setting-a4-input'),
  settingVibrate: $('setting-vibrate'),
};

// ============================================================================
// 半圓指針幾何工具（圓心 160, 152，半徑 128，角度 -78deg ~ +78deg 對應 -50 ~ +50 cents）
// ============================================================================
const GAUGE_CX = 160;
const GAUGE_CY = 152;
const GAUGE_R = 128;
const MAX_ANGLE_DEG = 78;

function centsToAngleDeg(cents) {
  const clamped = Math.max(-50, Math.min(50, cents));
  return (clamped / 50) * MAX_ANGLE_DEG;
}

function polarToCartesian(cx, cy, r, angleDegFromTop) {
  const rad = ((angleDegFromTop - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx, cy, r, startDeg, endDeg) {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = endDeg - startDeg <= 180 ? 0 : 1;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function buildGaugeTicks() {
  const svgNS = 'http://www.w3.org/2000/svg';
  dom.gaugeTicks.innerHTML = '';

  // 古典老式表盤細密刻度：每 2.5 cents 一格，0 最長，±10 / ±25 / ±50 為主刻度
  for (let i = -20; i <= 20; i += 1) {
    const c = i * 2.5;
    const deg = centsToAngleDeg(c);
    const isCenter = c === 0;
    const isMajor = Math.abs(c) === 10 || Math.abs(c) === 25 || Math.abs(c) === 50;
    const isMedium = !isCenter && !isMajor && c % 5 === 0;

    const innerR = isCenter
      ? GAUGE_R - 23
      : isMajor
        ? GAUGE_R - 17
        : isMedium
          ? GAUGE_R - 11
          : GAUGE_R - 6;
    const outerR = isCenter ? GAUGE_R + 7 : GAUGE_R + 5;

    const p1 = polarToCartesian(GAUGE_CX, GAUGE_CY, innerR, deg);
    const p2 = polarToCartesian(GAUGE_CX, GAUGE_CY, outerR, deg);

    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', p1.x.toFixed(2));
    line.setAttribute('y1', p1.y.toFixed(2));
    line.setAttribute('x2', p2.x.toFixed(2));
    line.setAttribute('y2', p2.y.toFixed(2));
    line.setAttribute(
      'class',
      isCenter
        ? 'gauge-tick gauge-tick-center'
        : isMajor
          ? 'gauge-tick gauge-tick-major'
          : isMedium
            ? 'gauge-tick gauge-tick-med'
            : 'gauge-tick gauge-tick-fine'
    );
    dom.gaugeTicks.appendChild(line);
  }
}

function updateGaugeToleranceArcs() {
  const tol = settings.toleranceCents;
  const closeMax = Math.max(15, tol + 10);
  const okDeg = centsToAngleDeg(tol);
  const closeDeg = centsToAngleDeg(closeMax);

  dom.gaugeOkArc.setAttribute('d', describeArc(GAUGE_CX, GAUGE_CY, GAUGE_R, -okDeg, okDeg));
  dom.gaugeCloseArc.setAttribute('d', describeArc(GAUGE_CX, GAUGE_CY, GAUGE_R, -closeDeg, closeDeg));
}

function setNeedleCents(cents) {
  const angle = centsToAngleDeg(cents);
  dom.gaugeNeedleGroup.setAttribute('transform', `rotate(${angle.toFixed(2)} ${GAUGE_CX} ${GAUGE_CY})`);

  const clamped = Math.max(-50, Math.min(50, cents));
  const pct = ((clamped + 50) / 100) * 100;
  dom.colorbarMarker.style.left = `${pct.toFixed(1)}%`;
}

// ============================================================================
// 樂器 UI 渲染與切換
// ============================================================================
function getTargetById(id) {
  return state.targets.find((t) => t.id === id) || state.targets[0];
}

function formatTargetSubtext(target) {
  if (target.concertLabel) {
    return `${target.concertLabel} · ${target.freq.toFixed(1)} Hz`;
  }
  return `目標 ${target.freq.toFixed(1)} Hz`;
}

function renderInstrumentDialog() {
  dom.instrumentGridStrings.innerHTML = '';
  dom.instrumentGridWinds.innerHTML = '';

  for (const inst of INSTRUMENTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'instrument-option';
    btn.dataset.instrumentId = inst.id;
    const isActive = inst.id === state.instrument.id;
    if (isActive) btn.classList.add('is-active');
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');

    btn.innerHTML = `
      <span class="instrument-option-main">
        <span class="instrument-option-name">${inst.name}</span>
        <span class="instrument-option-meta">${inst.keyLabel} · ${inst.summary}</span>
      </span>
      <span class="instrument-option-badge">${isActive ? '使用中' : '選擇'}</span>
    `;

    btn.addEventListener('click', () => {
      selectInstrument(inst.id);
      closeDialog(dom.instrumentDialog);
    });

    if (inst.family === 'strings') {
      dom.instrumentGridStrings.appendChild(btn);
    } else {
      dom.instrumentGridWinds.appendChild(btn);
    }
  }
}

function renderTargetControls() {
  // 1. 主畫面四格目標鍵
  dom.stringsBar.innerHTML = '';
  for (const t of state.targets) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'string-pad';
    btn.dataset.stringId = t.id;
    btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = `
      <span class="string-check" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 8.5 6.5 12 13 4.5"/></svg>
      </span>
      <span class="string-letter">${t.shortName}</span>
      <span class="string-sub">${t.subLabel} · <span class="tabular-nums" data-freq-for="${t.id}">${t.freq.toFixed(1)}</span></span>
    `;
    btn.addEventListener('click', () => handleTargetPadClick(t.id));
    dom.stringsBar.appendChild(btn);
  }

  // 2. 進度 Chips（依建議順序排列）
  dom.progressChips.innerHTML = '';
  for (const id of state.instrument.tuningOrder) {
    const t = getTargetById(id);
    const span = document.createElement('span');
    span.className = 'progress-chip';
    span.dataset.progressId = t.id;
    span.textContent = `${t.shortName} 未調`;
    dom.progressChips.appendChild(span);
  }

  // 3. 獨立四格參考音播放按鈕
  dom.refStringButtons.innerHTML = '';
  for (const t of state.targets) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ref-play-btn';
    btn.dataset.refString = t.id;
    btn.textContent = `播 ${t.shortName}`;
    btn.addEventListener('click', () => handlePlayReference(t.id));
    dom.refStringButtons.appendChild(btn);
  }
}

function selectInstrument(instrumentId) {
  const inst = getInstrumentById(instrumentId);
  settings.instrumentId = inst.id;
  saveSettings(settings);

  audioEngine.stopReferenceTone(true);
  smoother.reset();

  state.instrument = inst;
  state.targets = getTargetsForInstrument(inst.id, settings.a4Hz);
  state.lockedTargetId = null;
  state.activeTargetId = inst.tuningOrder[0];
  state.tunedMap = createEmptyTunedMap(inst);
  state.inTuneSince = null;
  state.lastVibratedKey = null;

  syncInstrumentMetaUI();
  renderTargetControls();
  renderInstrumentDialog();
  syncStringsAndProgressUI();
  syncMicStatusUI();
  setIdleVisual(audioEngine.isListening ? getPromptToPlayText() : '按下開始調音');
}

function getPromptToPlayText() {
  return state.instrument.family === 'winds' ? '請吹長音靠近麥克風' : '請拉長音靠近麥克風';
}

function getIdleDirectionText() {
  return state.instrument.family === 'winds' ? '請吹長音' : '請拉空弦';
}

function syncInstrumentMetaUI() {
  const inst = state.instrument;
  const isWind = inst.family === 'winds';

  // 同步切換主調音面板的樂器專屬材質與色票
  document.documentElement.dataset.instrument = inst.id;

  dom.headerInstrumentName.textContent = inst.name;
  dom.deckInstrumentName.textContent = inst.name;
  dom.deckInstrumentMeta.textContent = `${inst.keyLabel}（${inst.summary}）`;
  dom.progressSectionTitle.textContent = isWind
    ? `常用對音進度（${inst.orderLabel}）`
    : `調音進度（${inst.orderLabel}）`;

  dom.colorbarLowLabel.textContent = isWind ? '偏低（推入）' : '偏低（轉緊）';
  dom.colorbarHighLabel.textContent = isWind ? '偏高（拉出）' : '偏高（放鬆）';
}

function handleTargetPadClick(id) {
  if (state.lockedTargetId === id) {
    state.lockedTargetId = null;
  } else {
    state.lockedTargetId = id;
    state.activeTargetId = id;
  }
  smoother.reset();
  state.inTuneSince = null;
  const focus = getTargetById(state.lockedTargetId || state.activeTargetId);
  dom.displayNote.textContent = focus.shortName;
  dom.displayTargetHz.textContent = formatTargetSubtext(focus);
  syncStringsAndProgressUI();
}

// ============================================================================
// UI 同步與繪製
// ============================================================================
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  dom.metaThemeColor.setAttribute('content', theme === 'light' ? '#F3E2B8' : '#171210');

  document.querySelectorAll('#setting-theme-group [data-theme]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.theme === theme);
  });
}

function syncA4UI() {
  const hz = settings.a4Hz;
  state.targets = getTargetsForInstrument(state.instrument.id, hz);

  dom.headerA4Label.textContent = `A4 ${hz}`;
  dom.deckA4Value.textContent = `${hz} Hz`;
  dom.settingA4Range.value = String(hz);
  dom.settingA4Input.value = String(hz);

  for (const t of state.targets) {
    document.querySelectorAll(`[data-freq-for="${t.id}"]`).forEach((el) => {
      el.textContent = t.freq.toFixed(1);
    });
  }

  document.querySelectorAll('[data-a4-preset]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.a4Preset) === hz);
  });

  const active = getTargetById(state.lockedTargetId || state.activeTargetId);
  dom.displayTargetHz.textContent = formatTargetSubtext(active);
}

function syncStringsAndProgressUI() {
  const inst = state.instrument;
  const nextId = getNextRecommendedString(state.tunedMap, inst.tuningOrder);

  document.querySelectorAll('.string-pad').forEach((pad) => {
    const id = pad.dataset.stringId;
    const isLocked = state.lockedTargetId === id;
    const isActive = state.activeTargetId === id;
    const isTuned = Boolean(state.tunedMap[id]);

    pad.classList.toggle('is-locked', isLocked);
    pad.classList.toggle('is-active', !isLocked && isActive);
    pad.classList.toggle('is-tuned', isTuned);
    pad.classList.toggle('is-recommended', id === nextId && !isTuned);
    pad.setAttribute('aria-pressed', isLocked ? 'true' : 'false');
  });

  document.querySelectorAll('[data-progress-id]').forEach((chip) => {
    const id = chip.dataset.progressId;
    const target = getTargetById(id);
    const isTuned = Boolean(state.tunedMap[id]);
    chip.classList.toggle('is-tuned', isTuned);
    chip.textContent = isTuned ? `${target.shortName} 已準` : `${target.shortName} 未調`;
  });

  if (nextId) {
    const nextTarget = getTargetById(nextId);
    dom.nextHintInline.textContent = `建議先調 ${nextTarget.shortName}`;
    dom.progressSummary.textContent =
      inst.mode === 'chromatic'
        ? `自動模式可辨識全音域半音（${inst.keyLabel}）；點上方常用音可鎖定單一目標。`
        : `建議先調 ${nextTarget.shortName}。點選上方目標可手動鎖定，再點一次恢復自動辨識。`;
  } else {
    dom.nextHintInline.textContent = '常用對音皆已調準！';
    dom.progressSummary.textContent = `太棒了！${inst.name} 常用音皆已調準，建議再輕吹／輕拉基準音複查。`;
  }

  if (state.lockedTargetId) {
    const locked = getTargetById(state.lockedTargetId);
    dom.modeBadge.textContent = `手動鎖定 ${locked.shortName}`;
  } else {
    dom.modeBadge.textContent = inst.mode === 'chromatic' ? '自動全音域' : '自動辨弦';
  }

  syncRefPlayButtonsUI();
}

function syncRefPlayButtonsUI() {
  const playingId = audioEngine.playingStringId;
  const focus = getTargetById(state.lockedTargetId || state.activeTargetId);

  const isPlayingFocus = Boolean(playingId);
  dom.btnPlayCurrentRef.dataset.playing = isPlayingFocus ? 'true' : 'false';
  if (isPlayingFocus) {
    const playingTarget = getTargetById(playingId);
    dom.btnPlayRefLabel.textContent = `停播 ${playingTarget.shortName}`;
  } else {
    dom.btnPlayRefLabel.textContent = `播 ${focus.shortName} 音`;
  }

  document.querySelectorAll('.ref-play-btn').forEach((btn) => {
    const id = btn.dataset.refString;
    const target = getTargetById(id);
    btn.classList.toggle('is-playing', playingId === id);
    btn.textContent = playingId === id ? `停 ${target.shortName}` : `播 ${target.shortName}`;
  });
}

function syncMicStatusUI() {
  const active = audioEngine.isListening;
  const pausedByRef = active && audioEngine.isPlayingRef;

  dom.btnToggleMic.dataset.active = active ? 'true' : 'false';
  dom.btnToggleMicLabel.textContent = active ? '停止調音' : '開始調音';
  dom.iconMicOn.hidden = active;
  dom.iconMicStop.hidden = !active;

  if (!active) {
    dom.micStatusPill.dataset.state = 'idle';
    dom.micStatusText.textContent = '待機中';
  } else if (pausedByRef) {
    dom.micStatusPill.dataset.state = 'paused';
    dom.micStatusText.textContent = '播參考音（暫停辨識）';
  } else {
    dom.micStatusPill.dataset.state = 'listening';
    dom.micStatusText.textContent = '收音中';
  }
}

function setIdleVisual(message = '按下開始調音') {
  const focus = getTargetById(state.lockedTargetId || state.activeTargetId);
  dom.displayNote.textContent = focus.shortName;
  dom.displayTargetHz.textContent = formatTargetSubtext(focus);
  dom.displayStatusWord.textContent = message;
  dom.displayMeasuredHz.textContent = '--.- Hz';
  dom.displayCents.textContent = '--';
  dom.displayDirection.textContent = audioEngine.isListening
    ? getPromptToPlayText()
    : getIdleDirectionText();

  dom.noteReadoutHeader.dataset.zone = 'idle';
  dom.gaugeContainer.dataset.zone = 'idle';
  dom.metricsStrip.dataset.zone = 'idle';
  setNeedleCents(0);
}

// ============================================================================
// 即時音高偵測迴圈（約 18 次/秒更新畫面）
// ============================================================================
function startDetectionLoop() {
  if (state.rafId) cancelAnimationFrame(state.rafId);

  const tick = (now) => {
    if (!audioEngine.isListening) {
      state.rafId = null;
      return;
    }

    state.rafId = requestAnimationFrame(tick);

    if (now - state.lastRenderAt < 55) return;
    state.lastRenderAt = now;

    syncMicStatusUI();

    if (audioEngine.isPlayingRef) {
      smoother.reset();
      state.inTuneSince = null;
      dom.displayStatusWord.textContent = '播放參考音中';
      dom.displayDirection.textContent = '聆聽基準音高';
      return;
    }

    const frame = audioEngine.getTimeDomainData();
    if (!frame) return;

    const inst = state.instrument;
    const lockedTarget = state.lockedTargetId ? getTargetById(state.lockedTargetId) : null;
    const targetFreqs = state.targets.map((t) => t.freq);

    const result = detectPitchYIN(frame.buffer, frame.sampleRate, {
      minFreq: inst.minFreq,
      maxFreq: inst.maxFreq,
      threshold: 0.15,
      minRms: 0.012,
      preferredFreq: lockedTarget ? lockedTarget.freq : null,
      targetFreqs: inst.mode === 'targets' ? targetFreqs : null,
    });

    if (!result.freq) {
      if (now - state.lastGoodFrameAt > 600) {
        smoother.reset();
        state.inTuneSince = null;
        setIdleVisual(getPromptToPlayText());
      }
      return;
    }

    state.lastGoodFrameAt = now;
    const smoothedFreq = smoother.pushFrequency(result.freq);
    if (!smoothedFreq) return;

    let displayNoteText;
    let displayTargetText;
    let cents;
    let matchedTargetId = null;
    let vibrationKey;

    if (lockedTarget) {
      displayNoteText = lockedTarget.shortName;
      displayTargetText = formatTargetSubtext(lockedTarget);
      cents = freqToCents(smoothedFreq, lockedTarget.freq);
      matchedTargetId = lockedTarget.id;
      state.activeTargetId = lockedTarget.id;
      vibrationKey = lockedTarget.id;
    } else if (inst.mode === 'chromatic') {
      const chrom = findNearestChromaticNote(smoothedFreq, settings.a4Hz, inst.transposeSemitones);
      displayNoteText = chrom.shortName;
      displayTargetText = chrom.concertLabel
        ? `${chrom.concertLabel} · ${chrom.freq.toFixed(1)} Hz`
        : `目標 ${chrom.freq.toFixed(1)} Hz`;
      cents = chrom.cents;
      vibrationKey = chrom.id;

      // 若剛好吹到 4 個常用對音之一，順便點亮進度
      const matchingPreset = state.targets.find((t) => t.semitonesFromA4 === chrom.semitonesFromA4);
      if (matchingPreset) {
        matchedTargetId = matchingPreset.id;
        state.activeTargetId = matchingPreset.id;
      }
    } else {
      const nearest = findNearestString(smoothedFreq, state.targets);
      const stableId = smoother.stabilizeStringId(nearest.string.id);
      const target = getTargetById(stableId);
      displayNoteText = target.shortName;
      displayTargetText = formatTargetSubtext(target);
      cents = freqToCents(smoothedFreq, target.freq);
      matchedTargetId = target.id;
      state.activeTargetId = target.id;
      vibrationKey = target.id;
    }

    const info = classifyTuning(cents, settings.toleranceCents, inst.family);

    dom.displayNote.textContent = displayNoteText;
    dom.displayTargetHz.textContent = displayTargetText;
    dom.displayStatusWord.textContent = info.statusText;
    dom.displayMeasuredHz.textContent = `${smoothedFreq.toFixed(1)} Hz`;
    dom.displayCents.textContent = `${formatCents(cents)} c`;
    dom.displayDirection.textContent = info.directionText;

    dom.noteReadoutHeader.dataset.zone = info.zone;
    dom.gaugeContainer.dataset.zone = info.zone;
    dom.metricsStrip.dataset.zone = info.zone;

    setNeedleCents(cents);

    if (info.zone === 'in-tune') {
      if (!state.inTuneSince) {
        state.inTuneSince = now;
      } else if (now - state.inTuneSince >= 650) {
        let newlyTuned = false;
        if (matchedTargetId) {
          newlyTuned = !state.tunedMap[matchedTargetId];
          state.tunedMap[matchedTargetId] = true;
        }
        if (newlyTuned || state.lastVibratedKey !== vibrationKey) {
          state.lastVibratedKey = vibrationKey;
          triggerHapticFeedback();
        }
      }
    } else {
      state.inTuneSince = null;
      if (state.lastVibratedKey === vibrationKey && Math.abs(cents) > settings.toleranceCents + 4) {
        state.lastVibratedKey = null;
      }
    }

    syncStringsAndProgressUI();
  };

  state.rafId = requestAnimationFrame(tick);
}

function triggerHapticFeedback() {
  if (!settings.vibrate) return;
  if (typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(45);
    } catch {
      // ignore
    }
  }
}

// ============================================================================
// 麥克風開關與錯誤處理
// ============================================================================
async function toggleMicrophone() {
  dom.micErrorBox.hidden = true;

  if (audioEngine.isListening) {
    stopTuning();
    return;
  }

  try {
    await audioEngine.startMicrophone();
    smoother.reset();
    state.inTuneSince = null;
    state.lastGoodFrameAt = performance.now();
    syncMicStatusUI();
    setIdleVisual(getPromptToPlayText());
    startDetectionLoop();
  } catch (err) {
    syncMicStatusUI();
    showMicError(err);
  }
}

function stopTuning() {
  if (state.rafId) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  audioEngine.stopMicrophone();
  smoother.reset();
  state.inTuneSince = null;
  syncMicStatusUI();
  setIdleVisual('按下開始調音');
}

function showMicError(err) {
  const code = err?.code || 'UNKNOWN';
  if (code === 'PERMISSION_DENIED') {
    dom.micErrorTitle.textContent = '麥克風權限未開啟';
    dom.micErrorDesc.textContent = '請依教學於瀏覽器設定中允許麥克風，不會自動重複要求權限。';
  } else if (code === 'INSECURE_CONTEXT') {
    dom.micErrorTitle.textContent = '需要 HTTPS 安全連線';
    dom.micErrorDesc.textContent = '瀏覽器規定麥克風僅能在 HTTPS（或 localhost）環境下使用。';
  } else if (code === 'NO_DEVICE') {
    dom.micErrorTitle.textContent = '找不到麥克風';
    dom.micErrorDesc.textContent = '請確認裝置麥克風已連接且未被停用。';
  } else {
    dom.micErrorTitle.textContent = '無法啟動麥克風';
    dom.micErrorDesc.textContent = err?.message || '請檢查麥克風是否被其他程式佔用。';
  }
  dom.micErrorBox.hidden = false;
}

// ============================================================================
// 參考音播放控制
// ============================================================================
async function handlePlayReference(targetId) {
  if (audioEngine.playingStringId === targetId) {
    audioEngine.stopReferenceTone(false);
    syncRefPlayButtonsUI();
    syncMicStatusUI();
    return;
  }

  const target = getTargetById(targetId);
  const durationSec = settings.refMode === 'continuous' ? 0 : 3;

  try {
    const playRes = await audioEngine.playReferenceTone(target.id, target.freq, {
      instrumentId: state.instrument.id,
      durationSec,
      volume: settings.refVolume,
      timbre: state.instrument.timbre,
      onEnded: () => {
        syncRefPlayButtonsUI();
        syncMicStatusUI();
      },
    });
    if (dom.refFallbackNotice) {
      dom.refFallbackNotice.hidden = playRes?.sourceType !== 'synth-fallback';
    }
    syncRefPlayButtonsUI();
    syncMicStatusUI();
  } catch {
    syncRefPlayButtonsUI();
  }
}

// ============================================================================
// 基準音與設定更新
// ============================================================================
function updateA4(newHz) {
  const clamped = Math.min(A4_MAX, Math.max(A4_MIN, Math.round(Number(newHz) || 440)));
  settings.a4Hz = clamped;
  saveSettings(settings);
  syncA4UI();

  if (audioEngine.playingStringId) {
    const id = audioEngine.playingStringId;
    audioEngine.stopReferenceTone(true);
    handlePlayReference(id);
  }
}

function openDialog(dialogEl) {
  if (!dialogEl) return;
  if (typeof dialogEl.showModal === 'function') {
    dialogEl.showModal();
  } else {
    dialogEl.setAttribute('open', '');
  }
}

function closeDialog(dialogEl) {
  if (!dialogEl) return;
  if (typeof dialogEl.close === 'function') {
    dialogEl.close();
  } else {
    dialogEl.removeAttribute('open');
  }
}

// ============================================================================
// 事件綁定
// ============================================================================
function bindEvents() {
  dom.btnToggleMic.addEventListener('click', toggleMicrophone);

  dom.btnPlayCurrentRef.addEventListener('click', () => {
    if (audioEngine.playingStringId) {
      audioEngine.stopReferenceTone(false);
      syncRefPlayButtonsUI();
      syncMicStatusUI();
      return;
    }
    const focusId = state.lockedTargetId || state.activeTargetId || state.targets[0].id;
    handlePlayReference(focusId);
  });

  // 樂器選擇彈窗觸發
  $('btn-open-instrument').addEventListener('click', () => openDialog(dom.instrumentDialog));
  $('btn-deck-switch-instrument').addEventListener('click', () => openDialog(dom.instrumentDialog));

  // 參考音模式（3 秒 / 持續）
  document.querySelectorAll('[data-ref-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      settings.refMode = btn.dataset.refMode === 'continuous' ? 'continuous' : '3s';
      saveSettings(settings);
      document.querySelectorAll('[data-ref-mode]').forEach((b) => {
        const active = b.dataset.refMode === settings.refMode;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-checked', active ? 'true' : 'false');
      });
    });
  });

  // 參考音音量
  dom.refVolumeSlider.addEventListener('input', () => {
    const pct = Number(dom.refVolumeSlider.value);
    settings.refVolume = pct / 100;
    dom.refVolumeLabel.textContent = `${pct}%`;
    audioEngine.setReferenceVolume(settings.refVolume);
    saveSettings(settings);
  });

  // 重置進度
  $('btn-reset-progress').addEventListener('click', () => {
    state.tunedMap = createEmptyTunedMap(state.instrument);
    state.lastVibratedKey = null;
    syncStringsAndProgressUI();
  });

  // 基準音 A4 調整
  $('btn-a4-minus').addEventListener('click', () => updateA4(settings.a4Hz - 1));
  $('btn-a4-plus').addEventListener('click', () => updateA4(settings.a4Hz + 1));
  $('btn-a4-chip').addEventListener('click', () => openDialog(dom.settingsDialog));

  document.querySelectorAll('[data-a4-preset]').forEach((btn) => {
    btn.addEventListener('click', () => updateA4(Number(btn.dataset.a4Preset)));
  });

  dom.settingA4Range.addEventListener('input', () => updateA4(dom.settingA4Range.value));
  dom.settingA4Input.addEventListener('change', () => updateA4(dom.settingA4Input.value));

  // 準度門檻
  document.querySelectorAll('#setting-tolerance-group [data-tolerance]').forEach((btn) => {
    btn.addEventListener('click', () => {
      settings.toleranceCents = Number(btn.dataset.tolerance);
      saveSettings(settings);
      document.querySelectorAll('#setting-tolerance-group [data-tolerance]').forEach((b) => {
        b.classList.toggle('is-active', Number(b.dataset.tolerance) === settings.toleranceCents);
      });
      updateGaugeToleranceArcs();
    });
  });

  // 指針靈敏度
  document.querySelectorAll('#setting-sensitivity-group [data-sensitivity]').forEach((btn) => {
    btn.addEventListener('click', () => {
      settings.sensitivity = btn.dataset.sensitivity;
      saveSettings(settings);
      smoother.setSensitivity(settings.sensitivity);
      document.querySelectorAll('#setting-sensitivity-group [data-sensitivity]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.sensitivity === settings.sensitivity);
      });
    });
  });

  // 震動開關
  dom.settingVibrate.addEventListener('change', () => {
    settings.vibrate = dom.settingVibrate.checked;
    saveSettings(settings);
  });

  // 主題切換
  document.querySelectorAll('#setting-theme-group [data-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      settings.theme = btn.dataset.theme === 'dark' ? 'dark' : 'light';
      saveSettings(settings);
      applyTheme(settings.theme);
    });
  });

  // 彈窗開啟按鈕
  $('btn-open-settings').addEventListener('click', () => openDialog(dom.settingsDialog));
  $('btn-open-guide').addEventListener('click', () => openDialog(dom.guideDialog));
  $('btn-open-mic-help').addEventListener('click', () => openDialog(dom.micHelpDialog));
  $('btn-open-ios-install').addEventListener('click', () => openDialog(dom.iosInstallDialog));

  // iPhone 底部 Tab Bar 切換與快捷開窗
  document.querySelectorAll('[data-mobile-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.mobileTab;
      document.body.dataset.mobileTab = tab;
      document.querySelectorAll('[data-mobile-tab]').forEach((b) => {
        const active = b.dataset.mobileTab === tab;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-current', active ? 'page' : 'false');
      });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  });

  document.querySelectorAll('[data-mobile-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.mobileAction === 'guide') openDialog(dom.guideDialog);
      if (btn.dataset.mobileAction === 'settings') openDialog(dom.settingsDialog);
    });
  });

  // 所有彈窗關閉鍵＋點擊背景遮罩關閉
  document.querySelectorAll('.app-dialog').forEach((dialog) => {
    dialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => closeDialog(dialog));
    });
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) closeDialog(dialog);
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      audioEngine.resumeIfNeeded();
    } else {
      audioEngine.stopReferenceTone(true);
      syncRefPlayButtonsUI();
    }
  });

  window.addEventListener('pagehide', () => {
    audioEngine.stopReferenceTone(true);
    stopTuning();
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    dom.btnInstallPwa.hidden = false;
  });

  dom.btnInstallPwa.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    try {
      await state.deferredInstallPrompt.userChoice;
    } catch {
      // ignore
    }
    state.deferredInstallPrompt = null;
    dom.btnInstallPwa.hidden = true;
  });

  dom.btnSwUpdate.addEventListener('click', () => {
    if (state.waitingWorker) {
      state.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    }
  });
}

// ============================================================================
// Service Worker 註冊
// ============================================================================
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');

      if (reg.waiting) {
        state.waitingWorker = reg.waiting;
        dom.swUpdateBanner.hidden = false;
      }

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            state.waitingWorker = newWorker;
            dom.swUpdateBanner.hidden = false;
          }
        });
      });

      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
    } catch {
      // ignore
    }
  });
}

// ============================================================================
// 初始化
// ============================================================================
function init() {
  document.body.dataset.mobileTab = 'tuner';
  buildGaugeTicks();
  applyTheme(settings.theme);
  updateGaugeToleranceArcs();
  syncInstrumentMetaUI();
  renderTargetControls();
  renderInstrumentDialog();
  syncA4UI();

  document.querySelectorAll('#setting-tolerance-group [data-tolerance]').forEach((b) => {
    b.classList.toggle('is-active', Number(b.dataset.tolerance) === settings.toleranceCents);
  });
  document.querySelectorAll('#setting-sensitivity-group [data-sensitivity]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.sensitivity === settings.sensitivity);
  });
  document.querySelectorAll('[data-ref-mode]').forEach((b) => {
    const active = b.dataset.refMode === settings.refMode;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-checked', active ? 'true' : 'false');
  });

  dom.settingVibrate.checked = settings.vibrate;
  const volPct = Math.round(settings.refVolume * 100);
  dom.refVolumeSlider.value = String(volPct);
  dom.refVolumeLabel.textContent = `${volPct}%`;

  syncStringsAndProgressUI();
  syncMicStatusUI();
  setIdleVisual('按下開始調音');

  bindEvents();
  registerServiceWorker();
}

init();
