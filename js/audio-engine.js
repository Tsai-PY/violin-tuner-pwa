/**
 * Web Audio 麥克風擷取、iOS 音訊解鎖、參考音合成與 Wake Lock 模組
 * 隱私保證：所有音訊僅在裝置端即時分析，不錄音、不上傳、不存檔。
 */

export class AudioEngine {
  constructor() {
    this.audioCtx = null;
    this.stream = null;
    this.sourceNode = null;
    this.analyser = null;
    this.timeBuffer = null;
    this.isListening = false;

    // 參考音合成節點
    this.refNodes = null;
    this.refTimer = null;
    this.refResumeTimer = null;
    this.isPlayingRef = false;
    this.playingStringId = null;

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
   * 播放參考音（依樂器家族調整泛音音色：弦樂／大提琴／長笛／單簧管／雙簧管／薩克斯風）
   * 播放時 isPlayingRef = true，供主迴圈自動暫停辨識避免喇叭回授誤判
   */
  async playReferenceTone(stringId, freqHz, { durationSec = 3, volume = 0.65, timbre = 'string', onEnded } = {}) {
    await this.ensureAudioContext();
    this.stopReferenceTone(true);

    const ctx = this.audioCtx;
    const now = ctx.currentTime;

    const masterGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cutoffMult = timbre === 'flute' ? 3.2 : timbre === 'oboe' ? 6.0 : 5.0;
    filter.frequency.setValueAtTime(Math.min(3600, freqHz * cutoffMult), now);
    filter.Q.setValueAtTime(0.8, now);

    // 柔和淡入，避免爆音
    const peakGain = Math.max(0.02, Math.min(0.45, volume * 0.35));
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(peakGain, now + 0.06);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    // 依樂器特性合成柔和易聽辨的泛音組合
    const timbreMap = {
      string: [
        { mult: 1, amp: 1.0, type: 'sine' },
        { mult: 2, amp: 0.36, type: 'sine' },
        { mult: 3, amp: 0.16, type: 'triangle' },
        { mult: 4, amp: 0.06, type: 'sine' },
      ],
      cello: [
        { mult: 1, amp: 1.0, type: 'sine' },
        { mult: 2, amp: 0.55, type: 'sine' },
        { mult: 3, amp: 0.25, type: 'triangle' },
        { mult: 4, amp: 0.12, type: 'sine' },
      ],
      flute: [
        { mult: 1, amp: 1.0, type: 'sine' },
        { mult: 2, amp: 0.18, type: 'sine' },
        { mult: 3, amp: 0.05, type: 'sine' },
      ],
      clarinet: [
        // 單簧管奇數泛音較顯著
        { mult: 1, amp: 1.0, type: 'sine' },
        { mult: 3, amp: 0.34, type: 'sine' },
        { mult: 5, amp: 0.12, type: 'sine' },
      ],
      oboe: [
        { mult: 1, amp: 0.85, type: 'sine' },
        { mult: 2, amp: 0.45, type: 'triangle' },
        { mult: 3, amp: 0.32, type: 'sine' },
        { mult: 4, amp: 0.16, type: 'sine' },
      ],
      sax: [
        { mult: 1, amp: 1.0, type: 'sine' },
        { mult: 2, amp: 0.42, type: 'triangle' },
        { mult: 3, amp: 0.22, type: 'sine' },
        { mult: 4, amp: 0.10, type: 'sine' },
      ],
    };

    const harmonics = timbreMap[timbre] || timbreMap.string;

    const oscillators = harmonics.map((h) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = h.type;
      osc.frequency.setValueAtTime(freqHz * h.mult, now);
      g.gain.setValueAtTime(h.amp, now);
      osc.connect(g);
      g.connect(filter);
      osc.start(now);
      return { osc, gain: g };
    });

    this.refNodes = { oscillators, filter, masterGain, onEnded };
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
    const peakGain = Math.max(0.02, Math.min(0.45, volume * 0.35));
    this.refNodes.masterGain.gain.cancelScheduledValues(now);
    this.refNodes.masterGain.gain.setTargetAtTime(peakGain, now, 0.03);
  }

  /**
   * 停止參考音（含淡出與 180ms 尾音保護，避免餘音觸發麥克風誤判）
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
      const release = immediate ? 0.025 : 0.08;
      try {
        nodes.masterGain.gain.cancelScheduledValues(now);
        nodes.masterGain.gain.setValueAtTime(Math.max(0.0001, nodes.masterGain.gain.value), now);
        nodes.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + release);
        for (const { osc } of nodes.oscillators) {
          osc.stop(now + release + 0.02);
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
      // 保留短暫防回授延遲再恢復辨識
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
