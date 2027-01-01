import { pickBestSample } from './samples-manifest.js';

/**
 * Web Audio 麥克風擷取、iOS 音訊解鎖、7 種真實樂器錄音取樣播放（CC0）與備援合成引擎
 * 隱私保證：所有音訊僅在裝置端即時分析，不錄音、不上傳、不存檔。
 */

const INSTRUMENT_SYNTH_PROFILES = {
  // 小提琴：12 階弓弦諧波＋琴身共鳴峰（500Hz / 1500Hz / 3000Hz）＋弓咬弦＋5.6Hz 顫音
  violin: {
    harmonics: [1.0, 0.78, 0.62, 0.48, 0.36, 0.27, 0.20, 0.14, 0.10, 0.07, 0.045, 0.028],
    formants: [
      { freq: 500, gain: 5.0, q: 1.5 },
      { freq: 1500, gain: 3.5, q: 1.4 },
      { freq: 3000, gain: 5.5, q: 1.6 },
    ],
    lowpassStartMult: 2.4,
    lowpassHz: 5600,
    attackSec: 0.11,
    releaseSec: 0.26,
    vibratoRateHz: 5.6,
    vibratoDepthPct: 0.0046, // ±0.46% 頻率
    vibratoDelaySec: 0.30,
    ampVibratoDepth: 0.035,
    noiseAmp: 0.016,
    noiseSustainRatio: 0.22,
    noiseBandHz: 3400,
    noiseQ: 1.3,
    noiseDecaySec: 0.12,
    tongueClickAmp: 0,
    reverbWet: 0.22,
    outputScale: 0.34,
  },

  // 中提琴：11 階溫厚弓弦諧波＋中音共鳴峰（380Hz / 1150Hz / 2250Hz）＋溫暖弓感
  viola: {
    harmonics: [1.0, 0.88, 0.70, 0.52, 0.36, 0.24, 0.16, 0.10, 0.065, 0.04, 0.022],
    formants: [
      { freq: 380, gain: 5.5, q: 1.4 },
      { freq: 1150, gain: 4.0, q: 1.4 },
      { freq: 2250, gain: 3.8, q: 1.5 },
    ],
    lowpassStartMult: 2.1,
    lowpassHz: 3900,
    attackSec: 0.125,
    releaseSec: 0.28,
    vibratoRateHz: 5.2,
    vibratoDepthPct: 0.0043,
    vibratoDelaySec: 0.34,
    ampVibratoDepth: 0.03,
    noiseAmp: 0.014,
    noiseSustainRatio: 0.20,
    noiseBandHz: 2400,
    noiseQ: 1.2,
    noiseDecaySec: 0.14,
    tongueClickAmp: 0,
    reverbWet: 0.23,
    outputScale: 0.36,
  },

  // 大提琴：12 階厚重低音諧波＋強化二三泛音（讓手機喇叭清晰呈現 C2 65.4Hz）＋深木共鳴
  cello: {
    harmonics: [0.84, 1.0, 0.86, 0.68, 0.50, 0.34, 0.22, 0.14, 0.09, 0.055, 0.032, 0.018],
    formants: [
      { freq: 220, gain: 5.5, q: 1.3 },
      { freq: 650, gain: 4.8, q: 1.5 },
      { freq: 1500, gain: 3.5, q: 1.5 },
    ],
    lowpassStartMult: 2.0,
    lowpassHz: 2700,
    attackSec: 0.145,
    releaseSec: 0.32,
    vibratoRateHz: 4.9,
    vibratoDepthPct: 0.0040,
    vibratoDelaySec: 0.38,
    ampVibratoDepth: 0.028,
    noiseAmp: 0.013,
    noiseSustainRatio: 0.18,
    noiseBandHz: 1500,
    noiseQ: 1.1,
    noiseDecaySec: 0.16,
    tongueClickAmp: 0,
    reverbWet: 0.24,
    outputScale: 0.39,
  },

  // 長笛：基頻純淨飽滿、諧波少而柔和＋低量吹口氣息噪聲（Breath Noise）＋柔和起音
  flute: {
    harmonics: [1.0, 0.28, 0.08, 0.028, 0.012, 0.005],
    formants: [
      { freq: 950, gain: 2.2, q: 1.0 },
      { freq: 2600, gain: 1.5, q: 1.1 },
    ],
    lowpassStartMult: 2.2,
    lowpassHz: 4200,
    attackSec: 0.105,
    releaseSec: 0.22,
    vibratoRateHz: 5.3,
    vibratoDepthPct: 0.0028,
    vibratoDelaySec: 0.32,
    ampVibratoDepth: 0.045,
    noiseAmp: 0.048,
    noiseSustainRatio: 0.62, // 持續柔和氣流聲
    noiseBandHz: 0, // 動態設為 2.2 × 基頻
    noiseQ: 2.2,
    noiseDecaySec: 0.12,
    tongueClickAmp: 0.008,
    reverbWet: 0.22,
    outputScale: 0.36,
  },

  // 單簧管：圓柱閉管聲學——奇數諧波（1、3、5、7、9、11）為主、空心溫暖＋略帶舌音起音＋直音不漂移
  clarinet: {
    harmonics: [1.0, 0.05, 0.68, 0.04, 0.36, 0.03, 0.18, 0.02, 0.09, 0.01, 0.045],
    formants: [
      { freq: 920, gain: 3.5, q: 1.3 },
      { freq: 1650, gain: 4.0, q: 1.5 },
    ],
    lowpassStartMult: 2.5,
    lowpassHz: 3100,
    attackSec: 0.068,
    releaseSec: 0.18,
    vibratoRateHz: 0, // 單簧管標準對音為穩定直音
    vibratoDepthPct: 0,
    vibratoDelaySec: 0,
    ampVibratoDepth: 0,
    noiseAmp: 0.012,
    noiseSustainRatio: 0.12,
    noiseBandHz: 2200,
    noiseQ: 1.8,
    noiseDecaySec: 0.07,
    tongueClickAmp: 0.026, // 輕微舌音起音
    reverbWet: 0.20,
    outputScale: 0.36,
  },

  // 雙簧管：雙簧片鼻音、諧波豐富且中高頻突出（1250Hz / 2850Hz）＋銳利清晰起音
  oboe: {
    harmonics: [0.58, 1.0, 0.92, 0.68, 0.46, 0.30, 0.18, 0.11, 0.065, 0.038, 0.022],
    formants: [
      { freq: 1250, gain: 7.0, q: 2.2 },
      { freq: 2850, gain: 5.0, q: 1.9 },
    ],
    lowpassStartMult: 3.4,
    lowpassHz: 4800,
    attackSec: 0.048, // 起音較銳利清晰
    releaseSec: 0.18,
    vibratoRateHz: 5.4,
    vibratoDepthPct: 0.0026,
    vibratoDelaySec: 0.42,
    ampVibratoDepth: 0.025,
    noiseAmp: 0.011,
    noiseSustainRatio: 0.15,
    noiseBandHz: 2800,
    noiseQ: 2.0,
    noiseDecaySec: 0.06,
    tongueClickAmp: 0.032,
    reverbWet: 0.20,
    outputScale: 0.29,
  },

  // 薩克斯風：諧波豐富厚實、略帶沙啞簧片質感＋舌音起音＋持續段溫暖顫音
  sax: {
    harmonics: [1.0, 0.84, 0.64, 0.48, 0.34, 0.23, 0.15, 0.095, 0.06, 0.036, 0.02],
    formants: [
      { freq: 820, gain: 5.0, q: 1.3 },
      { freq: 1750, gain: 4.5, q: 1.5 },
      { freq: 2900, gain: 2.5, q: 1.6 },
    ],
    lowpassStartMult: 2.6,
    lowpassHz: 3700,
    attackSec: 0.06,
    releaseSec: 0.23,
    vibratoRateHz: 5.1,
    vibratoDepthPct: 0.0040,
    vibratoDelaySec: 0.34,
    ampVibratoDepth: 0.032,
    noiseAmp: 0.024,
    noiseSustainRatio: 0.32, // 略帶沙啞簧片氣流質感
    noiseBandHz: 1950,
    noiseQ: 1.4,
    noiseDecaySec: 0.10,
    tongueClickAmp: 0.028, // 舌音起音
    reverbWet: 0.21,
    outputScale: 0.33,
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

    // 參考音合成節點、真實取樣快取、雜訊與木質殘響緩衝
    this.refNodes = null;
    this.refTimer = null;
    this.refResumeTimer = null;
    this.isPlayingRef = false;
    this.playingStringId = null;
    this.noiseBuffer = null;
    this.reverbBuffer = null;
    this.sampleBufferCache = new Map();
    this.sampleFetchPromises = new Map();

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
   * 建立 1 秒可循環白雜訊緩衝（供弓毛摩擦聲、長笛氣聲與舌音瞬態使用）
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
   * 程式生成 0.65 秒溫暖木質琴房／小型音樂廳立體聲殘響脈衝（免外部音檔、完全離線）
   */
  getRoomReverbBuffer(ctx) {
    if (this.reverbBuffer && this.reverbBuffer.sampleRate === ctx.sampleRate) {
      return this.reverbBuffer;
    }
    const durationSec = 0.65;
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // 早期反射＋平滑指數衰減，並以一階低通濾除刺耳高頻
        const decay = Math.pow(1 - t, 2.8);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * decay * 0.65;
      }
    }
    this.reverbBuffer = buf;
    return buf;
  }

  /**
   * 載入並解碼單一真實樂器取樣（MP3），自動快取於記憶體
   */
  async loadSampleBuffer(url) {
    if (this.sampleBufferCache.has(url)) {
      return this.sampleBufferCache.get(url);
    }
    if (this.sampleFetchPromises.has(url)) {
      return this.sampleFetchPromises.get(url);
    }

    const promise = (async () => {
      const ctx = await this.ensureAudioContext();
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Sample HTTP ${res.status}`);
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      this.sampleBufferCache.set(url, decoded);
      return decoded;
    })();

    this.sampleFetchPromises.set(url, promise);
    try {
      return await promise;
    } finally {
      this.sampleFetchPromises.delete(url);
    }
  }

  /**
   * 播放參考音：優先使用 CC0 真實樂器錄音取樣（以 playbackRate 精確校準至目標頻率／基準 A4），
   * 僅在取樣載入失敗時退回合成模擬音並回傳 sourceType: 'synth-fallback' 供畫面標示。
   */
  async playReferenceTone(
    stringId,
    freqHz,
    { instrumentId = 'violin', durationSec = 3, volume = 0.65, timbre = 'violin', onEnded } = {}
  ) {
    await this.ensureAudioContext();
    this.stopReferenceTone(true);

    const samplePick = pickBestSample(instrumentId, freqHz);
    if (samplePick) {
      try {
        const buffer = await this.loadSampleBuffer(samplePick.url);
        this.playDecodedSample(stringId, buffer, samplePick.playbackRate, {
          durationSec,
          volume,
          onEnded,
        });
        return { sourceType: 'sample', url: samplePick.url };
      } catch {
        // 真實取樣載入或解碼失敗時，退回備援合成音
      }
    }

    this.playSynthFallback(stringId, freqHz, { durationSec, volume, timbre, onEnded });
    return { sourceType: 'synth-fallback' };
  }

  /**
   * 以 Web Audio AudioBufferSourceNode 播放已校準的真實樂器錄音
   */
  playDecodedSample(stringId, buffer, playbackRate, { durationSec = 3, volume = 0.65, onEnded } = {}) {
    const ctx = this.audioCtx;
    const now = ctx.currentTime;

    const masterGain = ctx.createGain();
    const outputScale = 0.92;
    const peakGain = Math.max(0.05, Math.min(1.0, volume * outputScale));
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(peakGain, now + 0.025);
    masterGain.connect(ctx.destination);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(playbackRate, now);

    // 持續模式：在取樣穩定的中段循環播放，確保長音連續不中斷
    if (durationSec === 0 && buffer.duration > 1.6) {
      src.loop = true;
      src.loopStart = 0.55;
      src.loopEnd = Math.min(2.65, buffer.duration - 0.45);
    }

    src.connect(masterGain);
    src.start(now);

    this.refNodes = {
      stoppableNodes: [src],
      masterGain,
      outputScale,
      releaseSec: 0.16,
      onEnded,
    };
    this.isPlayingRef = true;
    this.playingStringId = stringId;

    if (durationSec > 0) {
      const effectiveDurMs = Math.min(
        durationSec * 1000,
        Math.max(800, (buffer.duration / playbackRate) * 1000 - 140)
      );
      this.refTimer = window.setTimeout(() => {
        this.stopReferenceTone(false);
      }, effectiveDurMs);
    }
  }

  /**
   * 備援合成音（僅在真實取樣無法載入時啟用）
   */
  playSynthFallback(stringId, freqHz, { durationSec = 3, volume = 0.65, timbre = 'violin', onEnded } = {}) {

    const ctx = this.audioCtx;
    const now = ctx.currentTime;
    const profile = INSTRUMENT_SYNTH_PROFILES[timbre] || INSTRUMENT_SYNTH_PROFILES.violin;

    // 1. 主輸出匯流排（乾訊號＋木質琴房殘響並聯）
    const masterGain = ctx.createGain();
    const peakGain = Math.max(0.02, Math.min(0.48, volume * profile.outputScale));
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(peakGain, now + profile.attackSec);

    const dryGain = ctx.createGain();
    dryGain.gain.setValueAtTime(1 - profile.reverbWet, now);
    masterGain.connect(dryGain);
    dryGain.connect(ctx.destination);

    // 柔和木質空間殘響，消除乾澀電子感
    const convolver = ctx.createConvolver();
    convolver.buffer = this.getRoomReverbBuffer(ctx);
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(profile.reverbWet, now);
    masterGain.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(ctx.destination);

    // 2. 動態低通濾波（起音時高頻由暖轉亮，模擬弓咬弦或氣流建立）
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    const maxLp = Math.min(ctx.sampleRate * 0.42, profile.lowpassHz);
    const startLp = Math.min(maxLp, Math.max(550, freqHz * profile.lowpassStartMult));
    lowpass.frequency.setValueAtTime(startLp, now);
    lowpass.frequency.exponentialRampToValueAtTime(maxLp, now + profile.attackSec * 1.35);
    lowpass.Q.setValueAtTime(0.75, now);

    // 振幅微調節點（供柔和氣息／弓壓震幅微動）
    const ampModGain = ctx.createGain();
    ampModGain.gain.setValueAtTime(1.0, now);
    lowpass.connect(ampModGain);
    ampModGain.connect(masterGain);

    // 3. 三段樂器琴身／管身共鳴峰（Formants）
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

    // 4. 多諧波 PeriodicWave 主振盪器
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

    // 5. 持續段自然延遲顫音（Vibrato 5–6Hz、±0.4–0.5% 頻率＋輕微振幅起伏）
    if (profile.vibratoRateHz > 0 && profile.vibratoDepthPct > 0) {
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(profile.vibratoRateHz, now);

      const pitchLfoGain = ctx.createGain();
      const depthHz = freqHz * profile.vibratoDepthPct;
      pitchLfoGain.gain.setValueAtTime(0.0001, now);
      pitchLfoGain.gain.setValueAtTime(0.0001, now + profile.vibratoDelaySec);
      pitchLfoGain.gain.linearRampToValueAtTime(depthHz, now + profile.vibratoDelaySec + 0.32);

      lfo.connect(pitchLfoGain);
      pitchLfoGain.connect(osc.frequency);

      if (profile.ampVibratoDepth > 0) {
        const ampLfoGain = ctx.createGain();
        ampLfoGain.gain.setValueAtTime(0.0001, now);
        ampLfoGain.gain.setValueAtTime(0.0001, now + profile.vibratoDelaySec);
        ampLfoGain.gain.linearRampToValueAtTime(
          profile.ampVibratoDepth,
          now + profile.vibratoDelaySec + 0.32
        );
        lfo.connect(ampLfoGain);
        ampLfoGain.connect(ampModGain.gain);
      }

      lfo.start(now);
      stoppableNodes.push(lfo);
    }

    // 6. 弓毛摩擦聲（提琴）或吹口氣息噪聲（長笛／薩克斯風）
    if (profile.noiseAmp > 0) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.getNoiseBuffer(ctx);
      noiseSrc.loop = true;

      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      const bandFreq = profile.noiseBandHz > 0
        ? profile.noiseBandHz
        : Math.min(4800, Math.max(950, freqHz * 2.2));
      noiseFilter.frequency.setValueAtTime(bandFreq, now);
      noiseFilter.Q.setValueAtTime(profile.noiseQ, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, now);
      noiseGain.gain.linearRampToValueAtTime(profile.noiseAmp, now + Math.min(0.045, profile.attackSec));

      if (profile.noiseDecaySec > 0) {
        const sustainLevel = Math.max(0.001, profile.noiseAmp * profile.noiseSustainRatio);
        noiseGain.gain.exponentialRampToValueAtTime(
          sustainLevel,
          now + profile.attackSec + profile.noiseDecaySec
        );
      }

      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(masterGain);
      noiseSrc.start(now);
      stoppableNodes.push(noiseSrc);
    }

    // 7. 木管舌音起音瞬態（單簧管／雙簧管／薩克斯風／長笛）
    if (profile.tongueClickAmp > 0) {
      const clickSrc = ctx.createBufferSource();
      clickSrc.buffer = this.getNoiseBuffer(ctx);

      const clickFilter = ctx.createBiquadFilter();
      clickFilter.type = 'bandpass';
      clickFilter.frequency.setValueAtTime(Math.min(3200, Math.max(900, freqHz * 2.6)), now);
      clickFilter.Q.setValueAtTime(2.0, now);

      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(profile.tongueClickAmp, now);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

      clickSrc.connect(clickFilter);
      clickFilter.connect(clickGain);
      clickGain.connect(masterGain);
      clickSrc.start(now);
      clickSrc.stop(now + 0.04);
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
   * 停止參考音（自然衰減不硬切，並保留尾音保護避免麥克風誤判）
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
      const release = immediate ? 0.035 : (nodes.releaseSec || 0.22);
      try {
        nodes.masterGain.gain.cancelScheduledValues(now);
        nodes.masterGain.gain.setValueAtTime(Math.max(0.0001, nodes.masterGain.gain.value), now);
        nodes.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + release);
        for (const n of nodes.stoppableNodes) {
          n.stop(now + release + 0.04);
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
      const tailMs = Math.round(((nodes?.releaseSec || 0.22) + 0.12) * 1000);
      this.refResumeTimer = window.setTimeout(() => {
        this.isPlayingRef = false;
        this.refResumeTimer = null;
      }, tailMs);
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
