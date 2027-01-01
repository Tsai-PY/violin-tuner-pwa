/**
 * Web Audio 麥克風擷取、iOS 音訊解鎖、7 種樂器聲學模擬參考音與 Wake Lock 模組
 * 隱私保證：所有音訊僅在裝置端即時分析，不錄音、不上傳、不存檔。
 */

/**
 * 7 種樂器聲學合成參數（泛音比例、共鳴峰 Formants、起音、氣息／弓摩擦瞬態與自然顫音）
 * 透過 PeriodicWave + BiquadFilterNode 共鳴峰濾波器，離線即可發出貼近真實樂器的音色。
 */
const INSTRUMENT_SYNTH_PROFILES = {
  // 小提琴：明亮弓弦泛音＋琴箱共鳴（480Hz）＋琴橋亮度峰（2400Hz）＋自然延遲顫音
  violin: {
    harmonics: [1.0, 0.72, 0.54, 0.38, 0.26, 0.18, 0.12, 0.08, 0.05],
    formants: [
      { freq: 480, gain: 4.5, q: 1.6 },
      { freq: 2400, gain: 5.0, q: 1.4 },
    ],
    lowpassHz: 4600,
    attackSec: 0.11,
    releaseSec: 0.12,
    vibratoRateHz: 5.4,
    vibratoDepthCents: 4.5,
    vibratoDelaySec: 0.35,
    noiseAmp: 0.018,
    noiseBandHz: 3200,
    noiseQ: 1.2,
    noiseDecaySec: 0.14,
    outputScale: 0.34,
  },

  // 中提琴：比小提琴更溫厚帶鼻音共鳴（370Hz / 1650Hz）
  viola: {
    harmonics: [1.0, 0.84, 0.62, 0.42, 0.24, 0.14, 0.08, 0.04],
    formants: [
      { freq: 370, gain: 5.0, q: 1.5 },
      { freq: 1650, gain: 4.0, q: 1.5 },
    ],
    lowpassHz: 3400,
    attackSec: 0.13,
    releaseSec: 0.13,
    vibratoRateHz: 5.0,
    vibratoDepthCents: 4.2,
    vibratoDelaySec: 0.38,
    noiseAmp: 0.016,
    noiseBandHz: 2200,
    noiseQ: 1.2,
    noiseDecaySec: 0.16,
    outputScale: 0.36,
  },

  // 大提琴：深沉飽滿弓弦＋強二三泛音（讓手機喇叭也能清楚聽見 C2 65.4Hz）
  cello: {
    harmonics: [0.85, 1.0, 0.78, 0.56, 0.38, 0.24, 0.14, 0.08, 0.04],
    formants: [
      { freq: 240, gain: 5.0, q: 1.4 },
      { freq: 760, gain: 4.5, q: 1.6 },
    ],
    lowpassHz: 2400,
    attackSec: 0.15,
    releaseSec: 0.16,
    vibratoRateHz: 4.6,
    vibratoDepthCents: 4.0,
    vibratoDelaySec: 0.42,
    noiseAmp: 0.014,
    noiseBandHz: 1400,
    noiseQ: 1.1,
    noiseDecaySec: 0.18,
    outputScale: 0.38,
  },

  // 長笛：純淨基頻為主＋細緻吹口氣息雜訊（Breath Noise）＋柔和氣息顫音
  flute: {
    harmonics: [1.0, 0.26, 0.07, 0.025, 0.01],
    formants: [
      { freq: 1100, gain: 2.0, q: 1.0 },
    ],
    lowpassHz: 3800,
    attackSec: 0.095,
    releaseSec: 0.11,
    vibratoRateHz: 5.1,
    vibratoDepthCents: 3.2,
    vibratoDelaySec: 0.32,
    noiseAmp: 0.045,
    noiseBandHz: 0, // 動態設為基頻的 2.2 倍，模擬吹口氣流聲
    noiseQ: 2.4,
    noiseDecaySec: 0, // 持續柔和氣聲
    outputScale: 0.36,
  },

  // 單簧管：圓柱閉管聲學——奇數泛音（1、3、5、7）顯著，偶數泛音極弱，溫潤木質直音
  clarinet: {
    harmonics: [1.0, 0.06, 0.64, 0.05, 0.32, 0.03, 0.14, 0.02, 0.06],
    formants: [
      { freq: 1450, gain: 3.5, q: 1.4 },
    ],
    lowpassHz: 2800,
    attackSec: 0.075,
    releaseSec: 0.09,
    vibratoRateHz: 0, // 單簧管對音為穩定直音
    vibratoDepthCents: 0,
    vibratoDelaySec: 0,
    noiseAmp: 0.012,
    noiseBandHz: 2400,
    noiseQ: 1.8,
    noiseDecaySec: 0.08,
    outputScale: 0.36,
  },

  // 雙簧管：圓錐雙簧特色——鼻音共鳴峰（1250Hz / 2700Hz），二三泛音飽滿具穿透力
  oboe: {
    harmonics: [0.62, 1.0, 0.88, 0.58, 0.36, 0.22, 0.12, 0.06],
    formants: [
      { freq: 1250, gain: 6.5, q: 2.2 },
      { freq: 2700, gain: 4.0, q: 1.8 },
    ],
    lowpassHz: 4200,
    attackSec: 0.065,
    releaseSec: 0.09,
    vibratoRateHz: 5.2,
    vibratoDepthCents: 3.0,
    vibratoDelaySec: 0.4,
    noiseAmp: 0.01,
    noiseBandHz: 2600,
    noiseQ: 2.0,
    noiseDecaySec: 0.07,
    outputScale: 0.30,
  },

  // 薩克斯風：圓錐單簧銅管身——豐富泛音＋溫暖銅管共鳴（950Hz / 2100Hz）＋輕微顫音
  sax: {
    harmonics: [1.0, 0.8, 0.56, 0.38, 0.25, 0.15, 0.09, 0.05],
    formants: [
      { freq: 950, gain: 4.5, q: 1.4 },
      { freq: 2100, gain: 3.5, q: 1.6 },
    ],
    lowpassHz: 3200,
    attackSec: 0.08,
    releaseSec: 0.11,
    vibratoRateHz: 4.9,
    vibratoDepthCents: 4.0,
    vibratoDelaySec: 0.36,
    noiseAmp: 0.02,
    noiseBandHz: 2200,
    noiseQ: 1.5,
    noiseDecaySec: 0.1,
    outputScale: 0.34,
  },
};

export class AudioEngine {
  constructor() {
    this.audioCtx = null;
    this.stream = null;
    this.sourceNode = null;
    this.analyser = null;
    this.timeBuffer = null;
    this.isListening = false;

    // 參考音合成節點與雜訊緩衝
    this.refNodes = null;
    this.refTimer = null;
    this.refResumeTimer = null;
    this.isPlayingRef = false;
    this.playingStringId = null;
    this.noiseBuffer = null;

    // 螢幕不熄 Wake Lock
    this.wakeLock = null;
  }

  /**
   * 必須在使用者點擊手勢內呼叫，確保符合 iOS Safari 音訊解鎖規範
   */
  async ensureAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw Object.assign(new Error('此瀏覽器不支援 Web Audio API'), { code: 'UNSUPPORTED' });
    }
    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  /**
   * 回前景或電話中斷結束後恢復 AudioContext
   */
  async resumeIfNeeded() {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      try {
        await this.audioCtx.resume();
      } catch {
        // 等待下一次使用者手勢
      }
    }
    if (this.isListening) {
      await this.requestWakeLock();
    }
  }

  /**
   * 開啟麥克風（關閉回音消除／降噪／自動增益以避免扭曲音高）
   */
  async startMicrophone() {
    if (this.isListening) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const isSecure = window.isSecureContext;
      throw Object.assign(
        new Error(isSecure ? '此瀏覽器不支援麥克風存取' : '麥克風需要 HTTPS 安全連線'),
        { code: isSecure ? 'UNSUPPORTED' : 'INSECURE_CONTEXT' }
      );
    }

    await this.ensureAudioContext();

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });
    } catch (err) {
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        throw Object.assign(new Error('麥克風權限被拒絕'), { code: 'PERMISSION_DENIED' });
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        throw Object.assign(new Error('找不到麥克風裝置'), { code: 'NO_DEVICE' });
      }
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        throw Object.assign(new Error('麥克風正被其他應用程式佔用'), { code: 'BUSY' });
      }
      throw Object.assign(new Error(err?.message || '無法開啟麥克風'), { code: 'UNKNOWN' });
    }

    this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);
    this.analyser = this.audioCtx.createAnalyser();
    // 4096 @ 48kHz 可穩定偵測至大提琴 C2 (65.4Hz / 55Hz 下限)；高取樣率自動升級 8192
    this.analyser.fftSize = this.audioCtx.sampleRate > 50000 ? 8192 : 4096;
    this.analyser.smoothingTimeConstant = 0;

    this.sourceNode.connect(this.analyser);
    this.timeBuffer = new Float32Array(this.analyser.fftSize);
    this.isListening = true;

    await this.requestWakeLock();
  }

  /**
   * 立即關閉麥克風與釋放軌道
   */
  stopMicrophone() {
    this.isListening = false;

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }

    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // ignore
      }
      this.analyser = null;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.stream = null;
    }

    this.timeBuffer = null;
    this.releaseWakeLock();
  }

  /**
   * 讀取最新時域取樣資料
   */
  getTimeDomainData() {
    if (!this.isListening || !this.analyser || !this.timeBuffer) return null;
    this.analyser.getFloatTimeDomainData(this.timeBuffer);
    return {
      buffer: this.timeBuffer,
      sampleRate: this.audioCtx ? this.audioCtx.sampleRate : 44100,
    };
  }

  /**
   * 建立 1 秒可循環白雜訊緩衝（供長笛氣聲與弓弦／簧片起音瞬態使用）
   */
  getNoiseBuffer(ctx) {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  /**
   * 依所選樂器播放真實聲學模擬參考音（PeriodicWave 泛音列＋共鳴峰濾波＋氣息／弓音＋自然顫音）
   * 播放時 isPlayingRef = true，供主迴圈自動暫停辨識避免喇叭回授誤判
   */
  async playReferenceTone(stringId, freqHz, { durationSec = 3, volume = 0.65, timbre = 'violin', onEnded } = {}) {
    await this.ensureAudioContext();
    this.stopReferenceTone(true);

    const ctx = this.audioCtx;
    const now = ctx.currentTime;
    const profile = INSTRUMENT_SYNTH_PROFILES[timbre] || INSTRUMENT_SYNTH_PROFILES.violin;

    // 1. 建立主輸出音量與包絡線
    const masterGain = ctx.createGain();
    const peakGain = Math.max(0.02, Math.min(0.48, volume * profile.outputScale));
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(peakGain, now + profile.attackSec);
    masterGain.connect(ctx.destination);

    // 2. 建立樂器共鳴峰（Formants）與低通濾波鏈
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(Math.min(ctx.sampleRate * 0.42, profile.lowpassHz), now);
    lowpass.Q.setValueAtTime(0.7, now);
    lowpass.connect(masterGain);

    let chainHead = lowpass;
    for (const f of profile.formants) {
      const peak = ctx.createBiquadFilter();
      peak.type = 'peaking';
      peak.frequency.setValueAtTime(f.freq, now);
      peak.gain.setValueAtTime(f.gain, now);
      peak.Q.setValueAtTime(f.q, now);
      peak.connect(chainHead);
      chainHead = peak;
    }

    // 3. 使用 PeriodicWave 建立該樂器精確泛音光譜（避免反鋸齒與相位雜訊）
    const real = new Float32Array(profile.harmonics.length + 1);
    const imag = new Float32Array(profile.harmonics.length + 1);
    for (let i = 0; i < profile.harmonics.length; i++) {
      imag[i + 1] = profile.harmonics[i];
    }
    const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });

    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.frequency.setValueAtTime(freqHz, now);
    osc.connect(chainHead);

    const stoppableNodes = [osc];

    // 4. 自然延遲顫音（Vibrato，僅弦樂／長笛／雙簧管／薩克斯風啟用，單簧管保持直音）
    if (profile.vibratoRateHz > 0 && profile.vibratoDepthCents > 0) {
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(profile.vibratoRateHz, now);

      // 轉換 cents 為 Hz 振幅：df = f * (2^(cents/1200) - 1)
      const depthHz = freqHz * (Math.pow(2, profile.vibratoDepthCents / 1200) - 1);
      lfoGain.gain.setValueAtTime(0.0001, now);
      lfoGain.gain.setValueAtTime(0.0001, now + profile.vibratoDelaySec);
      lfoGain.gain.linearRampToValueAtTime(depthHz, now + profile.vibratoDelaySec + 0.35);

      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      lfo.start(now);
      stoppableNodes.push(lfo);
    }

    // 5. 氣息聲（長笛持續柔和氣流）或弓弦／簧片起音瞬態
    if (profile.noiseAmp > 0) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.getNoiseBuffer(ctx);
      noiseSrc.loop = true;

      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      const bandFreq = profile.noiseBandHz > 0
        ? profile.noiseBandHz
        : Math.min(4800, Math.max(900, freqHz * 2.2));
      noiseFilter.frequency.setValueAtTime(bandFreq, now);
      noiseFilter.Q.setValueAtTime(profile.noiseQ, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, now);
      noiseGain.gain.linearRampToValueAtTime(profile.noiseAmp, now + Math.min(0.04, profile.attackSec));

      if (profile.noiseDecaySec > 0) {
        // 起音瞬態後衰減，保留細微弓弦摩擦質感
        noiseGain.gain.exponentialRampToValueAtTime(
          Math.max(0.001, profile.noiseAmp * 0.16),
          now + profile.attackSec + profile.noiseDecaySec
        );
      }

      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(masterGain);
      noiseSrc.start(now);
      stoppableNodes.push(noiseSrc);
    }

    osc.start(now);

    this.refNodes = {
      stoppableNodes,
      masterGain,
      outputScale: profile.outputScale,
      releaseSec: profile.releaseSec,
      onEnded,
    };
    this.isPlayingRef = true;
    this.playingStringId = stringId;

    if (durationSec > 0) {
      this.refTimer = window.setTimeout(() => {
        this.stopReferenceTone(false);
      }, durationSec * 1000);
    }
  }

  /**
   * 動態調整正在播放中的參考音音量
   */
  setReferenceVolume(volume) {
    if (!this.refNodes || !this.audioCtx) return;
    const now = this.audioCtx.currentTime;
    const scale = this.refNodes.outputScale || 0.35;
    const peakGain = Math.max(0.02, Math.min(0.48, volume * scale));
    this.refNodes.masterGain.gain.cancelScheduledValues(now);
    this.refNodes.masterGain.gain.setTargetAtTime(peakGain, now, 0.03);
  }

  /**
   * 停止參考音（含自然淡出與 180ms 尾音保護，避免餘音觸發麥克風誤判）
   */
  stopReferenceTone(immediate = false) {
    if (this.refTimer) {
      clearTimeout(this.refTimer);
      this.refTimer = null;
    }
    if (this.refResumeTimer) {
      clearTimeout(this.refResumeTimer);
      this.refResumeTimer = null;
    }

    const nodes = this.refNodes;
    this.refNodes = null;
    this.playingStringId = null;

    if (nodes && this.audioCtx) {
      const now = this.audioCtx.currentTime;
      const release = immediate ? 0.03 : (nodes.releaseSec || 0.1);
      try {
        nodes.masterGain.gain.cancelScheduledValues(now);
        nodes.masterGain.gain.setValueAtTime(Math.max(0.0001, nodes.masterGain.gain.value), now);
        nodes.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + release);
        for (const n of nodes.stoppableNodes) {
          n.stop(now + release + 0.03);
        }
      } catch {
        // ignore
      }
      if (nodes.onEnded && !immediate) {
        nodes.onEnded();
      }
    }

    if (immediate) {
      this.isPlayingRef = false;
    } else {
      this.refResumeTimer = window.setTimeout(() => {
        this.isPlayingRef = false;
        this.refResumeTimer = null;
      }, 180);
    }
  }

  async requestWakeLock() {
    if (!('wakeLock' in navigator) || this.wakeLock) return;
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
      this.wakeLock.addEventListener('release', () => {
        this.wakeLock = null;
      });
    } catch {
      // 不支援或省電模式限制時靜默忽略
    }
  }

  async releaseWakeLock() {
    if (!this.wakeLock) return;
    try {
      await this.wakeLock.release();
    } catch {
      // ignore
    }
    this.wakeLock = null;
  }
}
