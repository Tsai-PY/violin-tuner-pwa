/**
 * YIN 即時音高偵測演算法（針對小提琴四弦 150–800 Hz 最佳化）
 * 參考：de Cheveigné & Kawahara (2002), "YIN, a fundamental frequency estimator for speech and music"
 */

export const DEFAULT_MIN_FREQ = 150; // 低於 G3 (196 Hz) 容許嚴重走音
export const DEFAULT_MAX_FREQ = 800; // 高於 E5 (659.25 Hz) 容許偏高走音

/**
 * 計算訊號 RMS 音量
 */
export function computeRms(buffer) {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    const v = buffer[i];
    sum += v * v;
  }
  return Math.sqrt(sum / buffer.length);
}

/**
 * 拋物線內插法，提升 lag 的次取樣（sub-sample）精度
 */
function parabolicInterpolation(array, idx) {
  if (idx <= 0 || idx >= array.length - 1) return idx;
  const s0 = array[idx - 1];
  const s1 = array[idx];
  const s2 = array[idx + 1];
  const denom = 2 * (2 * s1 - s2 - s0);
  if (Math.abs(denom) < 1e-12) return idx;
  const delta = (s2 - s0) / denom;
  if (Math.abs(delta) > 1) return idx;
  return idx + delta;
}

/**
 * 使用 YIN 演算法估計單一音框的基頻
 * @param {Float32Array} buffer - 時域取樣資料（建議長度 2048 或 4096）
 * @param {number} sampleRate - 取樣率（例如 44100 或 48000）
 * @param {object} options
 * @param {number} [options.minFreq=150]
 * @param {number} [options.maxFreq=800]
 * @param {number} [options.threshold=0.15] - YIN CMNDF 門檻（愈低愈嚴格）
 * @param {number} [options.minRms=0.012] - 最小音量門檻
 * @param {number|null} [options.preferredFreq=null] - 手動鎖弦目標頻率，用於防泛音誤判
 * @param {number[]} [options.targetFreqs=null] - 四弦目標頻率清單，用於防八度泛音誤判
 */
export function detectPitchYIN(buffer, sampleRate, options = {}) {
  const {
    minFreq = DEFAULT_MIN_FREQ,
    maxFreq = DEFAULT_MAX_FREQ,
    threshold = 0.15,
    minRms = 0.012,
    preferredFreq = null,
    targetFreqs = null,
  } = options;

  const rms = computeRms(buffer);
  if (rms < minRms) {
    return { freq: null, confidence: 0, rms, reason: 'quiet' };
  }

  const maxTau = Math.min(
    Math.floor(buffer.length / 2),
    Math.ceil(sampleRate / minFreq)
  );
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));

  if (maxTau <= minTau + 2) {
    return { freq: null, confidence: 0, rms, reason: 'buffer_too_short' };
  }

  // 1. 計算 Difference Function d(tau) 與 Cumulative Mean Normalized Difference Function d'(tau)
  const yinBuffer = new Float32Array(maxTau + 1);
  yinBuffer[0] = 1;

  const halfLen = Math.min(Math.floor(buffer.length / 2), buffer.length - maxTau);
  let runningSum = 0;

  for (let tau = 1; tau <= maxTau; tau++) {
    let diffSum = 0;
    for (let i = 0; i < halfLen; i++) {
      const delta = buffer[i] - buffer[i + tau];
      diffSum += delta * delta;
    }
    runningSum += diffSum;
    yinBuffer[tau] = runningSum > 0 ? (diffSum * tau) / runningSum : 1;
  }

  // 2. 找出搜尋範圍內所有局部極小值候選點
  const valleys = [];
  for (let tau = minTau; tau < maxTau; tau++) {
    if (yinBuffer[tau] < yinBuffer[tau - 1] && yinBuffer[tau] <= yinBuffer[tau + 1]) {
      valleys.push({ tau, cmndf: yinBuffer[tau] });
    }
  }

  if (valleys.length === 0) {
    return { freq: null, confidence: 0, rms, reason: 'low_confidence' };
  }

  // 3. 依 YIN 標準規則先找第一個低於 threshold 的局部極小值
  let chosen = null;
  for (const v of valleys) {
    if (v.cmndf < threshold) {
      chosen = v;
      break;
    }
  }

  // 若沒有低於 threshold 的谷底，檢查是否接近某個目標頻率且品質尚可（< 0.22）
  if (!chosen) {
    let bestValley = valleys[0];
    for (const v of valleys) {
      if (v.cmndf < bestValley.cmndf) bestValley = v;
    }
    if (bestValley.cmndf < 0.22) {
      chosen = bestValley;
    } else {
      return { freq: null, confidence: Math.max(0, 1 - bestValley.cmndf), rms, reason: 'low_confidence' };
    }
  }

  // 4. 泛音與八度誤判防護
  // (A) 若使用者手動鎖定某條弦，優先檢查目標弦鄰域（±350 cents）是否有高品質谷底
  if (preferredFreq && preferredFreq >= minFreq && preferredFreq <= maxFreq) {
    const lowBound = preferredFreq * Math.pow(2, -350 / 1200);
    const highBound = preferredFreq * Math.pow(2, 350 / 1200);
    let bestPref = null;
    for (const v of valleys) {
      const f = sampleRate / v.tau;
      if (f >= lowBound && f <= highBound && v.cmndf < 0.24) {
        if (!bestPref || v.cmndf < bestPref.cmndf) {
          bestPref = v;
        }
      }
    }
    if (bestPref) {
      chosen = bestPref;
    }
  } else {
    // (B) 自動模式下：檢查是否誤抓到 2 倍泛音（例如 G3 196Hz 誤判為 392Hz）
    // 若 2 * chosen.tau 也在搜尋範圍內且谷底同樣夠深（<= chosen.cmndf + 0.08 且 < 0.22），優先取基頻
    const doubleTau = chosen.tau * 2;
    if (doubleTau < maxTau) {
      let bestSub = null;
      const searchRadius = Math.max(2, Math.round(chosen.tau * 0.06));
      for (const v of valleys) {
        if (Math.abs(v.tau - doubleTau) <= searchRadius && v.cmndf < 0.22) {
          if (!bestSub || v.cmndf < bestSub.cmndf) bestSub = v;
        }
      }
      if (bestSub && bestSub.cmndf <= chosen.cmndf + 0.08) {
        // 若提供四弦清單，檢查基頻是否更接近四弦之一
        if (targetFreqs && targetFreqs.length > 0) {
          const fCurr = sampleRate / chosen.tau;
          const fSub = sampleRate / bestSub.tau;
          const distCurr = Math.min(...targetFreqs.map((t) => Math.abs(1200 * Math.log2(fCurr / t))));
          const distSub = Math.min(...targetFreqs.map((t) => Math.abs(1200 * Math.log2(fSub / t))));
          if (distSub <= distCurr + 30) {
            chosen = bestSub;
          }
        } else {
          chosen = bestSub;
        }
      }
    }
  }

  // 5. 拋物線內插取得精確頻率
  const refinedTau = parabolicInterpolation(yinBuffer, chosen.tau);
  const freq = sampleRate / refinedTau;

  if (!Number.isFinite(freq) || freq < minFreq || freq > maxFreq) {
    return { freq: null, confidence: 0, rms, reason: 'out_of_range' };
  }

  const confidence = Math.max(0, Math.min(1, 1 - chosen.cmndf));
  return { freq, confidence, rms, reason: 'ok' };
}

/**
 * 音高與指針平滑器：中位數濾波 + 指數平滑（EMA）+ 自動選弦防抖
 */
export class PitchSmoother {
  constructor(sensitivity = 'normal') {
    this.setSensitivity(sensitivity);
    this.reset();
  }

  setSensitivity(level) {
    this.sensitivity = level;
    if (level === 'stable') {
      this.medianSize = 5;
      this.emaAlpha = 0.22;
      this.switchConfirmFrames = 4;
    } else if (level === 'fast') {
      this.medianSize = 3;
      this.emaAlpha = 0.5;
      this.switchConfirmFrames = 2;
    } else {
      // normal
      this.medianSize = 3;
      this.emaAlpha = 0.34;
      this.switchConfirmFrames = 3;
    }
  }

  reset() {
    this.history = [];
    this.emaFreq = null;
    this.currentStringId = null;
    this.pendingStringId = null;
    this.pendingStringCount = 0;
  }

  /**
   * 推入一筆原始頻率，回傳平滑後頻率
   */
  pushFrequency(rawFreq) {
    if (!rawFreq || !Number.isFinite(rawFreq)) return null;

    // 若頻率突然大跳（換拉另一條弦，超過 250 cents），重置平滑緩衝讓反應迅速
    if (this.emaFreq !== null) {
      const jumpCents = Math.abs(1200 * Math.log2(rawFreq / this.emaFreq));
      if (jumpCents > 250) {
        this.history = [rawFreq];
        this.emaFreq = rawFreq;
        return rawFreq;
      }
    }

    this.history.push(rawFreq);
    if (this.history.length > this.medianSize) {
      this.history.shift();
    }

    const sorted = [...this.history].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];

    if (this.emaFreq === null) {
      this.emaFreq = median;
    } else {
      this.emaFreq = this.emaAlpha * median + (1 - this.emaAlpha) * this.emaFreq;
    }

    return this.emaFreq;
  }

  /**
   * 自動模式選弦防抖：連續數幀都指向同一條弦才切換
   */
  stabilizeStringId(candidateId) {
    if (!candidateId) return this.currentStringId;
    if (this.currentStringId === null) {
      this.currentStringId = candidateId;
      this.pendingStringId = null;
      this.pendingStringCount = 0;
      return candidateId;
    }
    if (candidateId === this.currentStringId) {
      this.pendingStringId = null;
      this.pendingStringCount = 0;
      return this.currentStringId;
    }
    if (candidateId === this.pendingStringId) {
      this.pendingStringCount += 1;
      if (this.pendingStringCount >= this.switchConfirmFrames) {
        this.currentStringId = candidateId;
        this.pendingStringId = null;
        this.pendingStringCount = 0;
      }
    } else {
      this.pendingStringId = candidateId;
      this.pendingStringCount = 1;
    }
    return this.currentStringId;
  }
}
