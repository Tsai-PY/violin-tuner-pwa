/**
 * 小提琴調音器 PWA 主控制模組
 */

import {
  A4_MAX,
  A4_MIN,
  classifyTuning,
  findNearestString,
  formatCents,
  freqToCents,
  getNextRecommendedString,
  getStringsForA4,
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

const state = {
  strings: getStringsForA4(settings.a4Hz),
  lockedStringId: null, // null = 自動辨弦；'G3' | 'D4' | 'A4' | 'E5' = 手動鎖弦
  activeStringId: 'A4', // 畫面目前聚焦的弦
  tunedMap: { G3: false, D4: false, A4: false, E5: false },
  inTuneSince: null,
  lastVibratedStringId: null,
  lastGoodFrameAt: 0,
  rafId: null,
  lastRenderAt: 0,
  deferredInstallPrompt: null,
  waitingWorker: null,
};

// ============================================================================
// DOM 參照
// ============================================================================
const $ = (id) => document.getElementById(id);

const dom = {
  metaThemeColor: $('meta-theme-color'),
  swUpdateBanner: $('sw-update-banner'),
  btnSwUpdate: $('btn-sw-update'),
  headerA4Label: $('header-a4-label'),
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

  metricsStrip: $('metrics-strip'),
  displayMeasuredHz: $('display-measured-hz'),
  displayCents: $('display-cents'),
  displayDirection: $('display-direction'),

  btnToggleMic: $('btn-toggle-mic'),
  btnToggleMicLabel: $('btn-toggle-mic-label'),
  iconMicOn: $('icon-mic-on'),
  iconMicStop: $('icon-mic-stop'),

  btnPlayCurrentRef: $('btn-play-current-ref'),
  btnPlayRefLabel: $('btn-play-ref-label'),

  progressSummary: $('progress-summary'),
  refVolumeSlider: $('ref-volume-slider'),
  refVolumeLabel: $('ref-volume-label'),

  btnInstallPwa: $('btn-install-pwa'),

  // Dialogs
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

  for (let c = -50; c <= 50; c += 5) {
    const deg = centsToAngleDeg(c);
    const isCenter = c === 0;
    const isMajor = c % 25 === 0 || Math.abs(c) === 15;
    const innerR = isCenter ? GAUGE_R - 20 : isMajor ? GAUGE_R - 16 : GAUGE_R - 10;
    const outerR = GAUGE_R + 7;

    const p1 = polarToCartesian(GAUGE_CX, GAUGE_CY, innerR, deg);
    const p2 = polarToCartesian(GAUGE_CX, GAUGE_CY, outerR, deg);

    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', p1.x.toFixed(2));
    line.setAttribute('y1', p1.y.toFixed(2));
    line.setAttribute('x2', p2.x.toFixed(2));
    line.setAttribute('y2', p2.y.toFixed(2));
    line.setAttribute(
      'class',
      isCenter ? 'gauge-tick gauge-tick-center' : isMajor ? 'gauge-tick gauge-tick-major' : 'gauge-tick'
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

  // 同步更新兒童色條標記位置（0% ~ 100%）
  const clamped = Math.max(-50, Math.min(50, cents));
  const pct = ((clamped + 50) / 100) * 100;
  dom.colorbarMarker.style.left = `${pct.toFixed(1)}%`;
}

// ============================================================================
// UI 同步與繪製
// ============================================================================
function getStringById(id) {
  return state.strings.find((s) => s.id === id) || state.strings[2];
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  dom.metaThemeColor.setAttribute('content', theme === 'dark' ? '#121316' : '#8B3A1E');

  document.querySelectorAll('#setting-theme-group [data-theme]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.theme === theme);
  });
}

function syncA4UI() {
  const hz = settings.a4Hz;
  state.strings = getStringsForA4(hz);

  dom.headerA4Label.textContent = `A4 ${hz}`;
  dom.deckA4Value.textContent = `${hz} Hz`;
  dom.settingA4Range.value = String(hz);
  dom.settingA4Input.value = String(hz);

  // 更新各弦目標頻率顯示
  for (const s of state.strings) {
    document.querySelectorAll(`[data-freq-for="${s.id}"]`).forEach((el) => {
      el.textContent = s.freq.toFixed(1);
    });
  }

  // 更新快捷鍵高亮
  document.querySelectorAll('[data-a4-preset]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.a4Preset) === hz);
  });

  // 更新目前焦點弦目標顯示
  const active = getStringById(state.activeStringId);
  dom.displayTargetHz.textContent = `目標 ${active.freq.toFixed(1)} Hz`;
}

function syncStringsAndProgressUI() {
  const nextId = getNextRecommendedString(state.tunedMap);

  document.querySelectorAll('.string-pad').forEach((pad) => {
    const id = pad.dataset.stringId;
    const isLocked = state.lockedStringId === id;
    const isActive = state.activeStringId === id;
    const isTuned = Boolean(state.tunedMap[id]);

    pad.classList.toggle('is-locked', isLocked);
    pad.classList.toggle('is-active', !isLocked && isActive);
    pad.classList.toggle('is-tuned', isTuned);
    pad.classList.toggle('is-recommended', id === nextId && !isTuned);
    pad.setAttribute('aria-pressed', isLocked ? 'true' : 'false');
  });

  document.querySelectorAll('[data-progress-id]').forEach((chip) => {
    const id = chip.dataset.progressId;
    const isTuned = Boolean(state.tunedMap[id]);
    chip.classList.toggle('is-tuned', isTuned);
    chip.textContent = isTuned ? `${id} 已準` : `${id} 未調`;
  });

  if (nextId) {
    dom.nextHintInline.textContent = `建議下一步：${nextId}`;
    dom.progressSummary.textContent = `依序建議調 ${nextId}。點選上方弦名可手動鎖定目標弦，再點一次恢復自動辨弦。`;
  } else {
    dom.nextHintInline.textContent = '四弦皆已調準！';
    dom.progressSummary.textContent = '太棒了！四條空弦皆已調準，建議再輕拉一次 A4 複查。';
  }

  dom.modeBadge.textContent = state.lockedStringId
    ? `手動鎖定 ${state.lockedStringId}`
    : '自動辨弦';

  syncRefPlayButtonsUI();
}

function syncRefPlayButtonsUI() {
  const playingId = audioEngine.playingStringId;
  const focusId = state.lockedStringId || state.activeStringId || 'A4';

  const isPlayingFocus = Boolean(playingId);
  dom.btnPlayCurrentRef.dataset.playing = isPlayingFocus ? 'true' : 'false';
  dom.btnPlayRefLabel.textContent = isPlayingFocus
    ? `停播 ${playingId}`
    : `播 ${focusId} 音`;

  document.querySelectorAll('.ref-play-btn').forEach((btn) => {
    const id = btn.dataset.refString;
    btn.classList.toggle('is-playing', playingId === id);
    btn.textContent = playingId === id ? `停 ${id}` : `播 ${id}`;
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
  const focus = getStringById(state.lockedStringId || state.activeStringId);
  dom.displayNote.textContent = focus.id;
  dom.displayTargetHz.textContent = `目標 ${focus.freq.toFixed(1)} Hz`;
  dom.displayStatusWord.textContent = message;
  dom.displayMeasuredHz.textContent = '--.- Hz';
  dom.displayCents.textContent = '--';
  dom.displayDirection.textContent = audioEngine.isListening ? '請拉長音靠近麥克風' : '請拉空弦';

  dom.noteReadoutHeader.dataset.zone = 'idle';
  dom.gaugeContainer.dataset.zone = 'idle';
  dom.metricsStrip.dataset.zone = 'idle';
  setNeedleCents(0);
}

// ============================================================================
// 即時音高偵測迴圈（約 15–20 次/秒更新畫面，避免指針亂跳）
// ============================================================================
function startDetectionLoop() {
  if (state.rafId) cancelAnimationFrame(state.rafId);

  const tick = (now) => {
    if (!audioEngine.isListening) {
      state.rafId = null;
      return;
    }

    state.rafId = requestAnimationFrame(tick);

    // 限制更新頻率在 ~18 Hz（約 55ms 一次），兼顧低延遲與閱讀穩定性
    if (now - state.lastRenderAt < 55) return;
    state.lastRenderAt = now;

    syncMicStatusUI();

    // 播放參考音期間自動暫停辨識，防止喇叭回授誤判
    if (audioEngine.isPlayingRef) {
      smoother.reset();
      state.inTuneSince = null;
      dom.displayStatusWord.textContent = '播放參考音中';
      dom.displayDirection.textContent = '聆聽基準音高';
      return;
    }

    const frame = audioEngine.getTimeDomainData();
    if (!frame) return;

    const lockedString = state.lockedStringId ? getStringById(state.lockedStringId) : null;
    const targetFreqs = state.strings.map((s) => s.freq);

    const result = detectPitchYIN(frame.buffer, frame.sampleRate, {
      minFreq: 150,
      maxFreq: 800,
      threshold: 0.15,
      minRms: 0.012,
      preferredFreq: lockedString ? lockedString.freq : null,
      targetFreqs,
    });

    if (!result.freq) {
      // 靜音或信心不足超過 600ms 才重置提示，避免換弓瞬間閃爍
      if (now - state.lastGoodFrameAt > 600) {
        smoother.reset();
        state.inTuneSince = null;
        setIdleVisual('請拉長音靠近麥克風');
      }
      return;
    }

    state.lastGoodFrameAt = now;
    const smoothedFreq = smoother.pushFrequency(result.freq);
    if (!smoothedFreq) return;

    let targetString;
    if (lockedString) {
      targetString = lockedString;
    } else {
      const nearest = findNearestString(smoothedFreq, state.strings);
      const stableId = smoother.stabilizeStringId(nearest.string.id);
      targetString = getStringById(stableId);
    }

    state.activeStringId = targetString.id;
    const cents = freqToCents(smoothedFreq, targetString.freq);
    const info = classifyTuning(cents, settings.toleranceCents);

    // 更新畫面
    dom.displayNote.textContent = targetString.id;
    dom.displayTargetHz.textContent = `目標 ${targetString.freq.toFixed(1)} Hz`;
    dom.displayStatusWord.textContent = info.statusText;
    dom.displayMeasuredHz.textContent = `${smoothedFreq.toFixed(1)} Hz`;
    dom.displayCents.textContent = `${formatCents(cents)} c`;
    dom.displayDirection.textContent = info.directionText;

    dom.noteReadoutHeader.dataset.zone = info.zone;
    dom.gaugeContainer.dataset.zone = info.zone;
    dom.metricsStrip.dataset.zone = info.zone;

    setNeedleCents(cents);

    // 穩定在準音綠區達 650ms 標記該弦已調準並觸發震動
    if (info.zone === 'in-tune') {
      if (!state.inTuneSince) {
        state.inTuneSince = now;
      } else if (now - state.inTuneSince >= 650) {
        const newlyTuned = !state.tunedMap[targetString.id];
        state.tunedMap[targetString.id] = true;
        if (newlyTuned || state.lastVibratedStringId !== targetString.id) {
          state.lastVibratedStringId = targetString.id;
          triggerHapticFeedback();
        }
      }
    } else {
      state.inTuneSince = null;
      if (state.lastVibratedStringId === targetString.id && Math.abs(cents) > settings.toleranceCents + 4) {
        state.lastVibratedStringId = null;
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
    setIdleVisual('請拉長音靠近麥克風');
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
async function handlePlayReference(stringId) {
  if (audioEngine.playingStringId === stringId) {
    audioEngine.stopReferenceTone(false);
    syncRefPlayButtonsUI();
    syncMicStatusUI();
    return;
  }

  const target = getStringById(stringId);
  const durationSec = settings.refMode === 'continuous' ? 0 : 3;

  try {
    await audioEngine.playReferenceTone(target.id, target.freq, {
      durationSec,
      volume: settings.refVolume,
      onEnded: () => {
        syncRefPlayButtonsUI();
        syncMicStatusUI();
      },
    });
    syncRefPlayButtonsUI();
    syncMicStatusUI();
  } catch {
    // 若音訊上下文異常，靜默恢復按鈕狀態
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

  // 若正在持續播參考音，即時重播新頻率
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
  // 開始／停止調音
  dom.btnToggleMic.addEventListener('click', toggleMicrophone);

  // 播放目前焦點弦參考音
  dom.btnPlayCurrentRef.addEventListener('click', () => {
    if (audioEngine.playingStringId) {
      audioEngine.stopReferenceTone(false);
      syncRefPlayButtonsUI();
      syncMicStatusUI();
      return;
    }
    const focusId = state.lockedStringId || state.activeStringId || 'A4';
    handlePlayReference(focusId);
  });

  // 四弦按鈕：點選鎖定，再點一次回自動
  document.querySelectorAll('.string-pad').forEach((pad) => {
    pad.addEventListener('click', () => {
      const id = pad.dataset.stringId;
      if (state.lockedStringId === id) {
        state.lockedStringId = null;
      } else {
        state.lockedStringId = id;
        state.activeStringId = id;
      }
      smoother.reset();
      state.inTuneSince = null;
      const focus = getStringById(state.lockedStringId || state.activeStringId);
      dom.displayNote.textContent = focus.id;
      dom.displayTargetHz.textContent = `目標 ${focus.freq.toFixed(1)} Hz`;
      syncStringsAndProgressUI();
    });
  });

  // 獨立四弦參考音按鈕
  document.querySelectorAll('.ref-play-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      handlePlayReference(btn.dataset.refString);
    });
  });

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

  // 重置四弦進度
  $('btn-reset-progress').addEventListener('click', () => {
    state.tunedMap = { G3: false, D4: false, A4: false, E5: false };
    state.lastVibratedStringId = null;
    syncStringsAndProgressUI();
  });

  // 基準音 A4 調整（主介面與設定共用）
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

  // 頁面切背景／回前景：iOS 音訊恢復，離開頁面前立即關閉麥克風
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

  // Android / Chrome PWA 安裝提示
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

  // Service Worker 更新按鈕
  dom.btnSwUpdate.addEventListener('click', () => {
    if (state.waitingWorker) {
      state.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    }
  });
}

// ============================================================================
// Service Worker 註冊（支援離線快取與溫和更新提示）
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
      // 本機非安全環境或停用 SW 時靜默略過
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
  syncA4UI();

  // 還原設定 UI 狀態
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
