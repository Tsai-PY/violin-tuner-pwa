/**
 * 真實樂器錄音取樣清單（全數經 YIN 實測校準至 A440 基準頻率；三種提琴已去除抖音保持穩定直音）
 * 授權來源：
 * - 小提琴／中提琴／大提琴／長笛／單簧管／雙簧管：VSCO 2 Community Edition (CC0 1.0 Public Domain)
 *   https://github.com/sgossner/VSCO-2-CE
 * - 薩克斯風：Versilian Community Sample Library (VCSL, CC0 1.0 Public Domain)
 *   https://github.com/sgossner/VCSL
 */

export const SAMPLE_MANIFEST = {
  "violin": [
    {
      "url": "./samples/violin_G3.mp3",
      "baseFreqHz": 196
    },
    {
      "url": "./samples/violin_E4.mp3",
      "baseFreqHz": 329.63
    },
    {
      "url": "./samples/violin_A4.mp3",
      "baseFreqHz": 440
    },
    {
      "url": "./samples/violin_E5.mp3",
      "baseFreqHz": 659.23
    }
  ],
  "viola": [
    {
      "url": "./samples/viola_C.mp3",
      "baseFreqHz": 130.81
    },
    {
      "url": "./samples/viola_G.mp3",
      "baseFreqHz": 196.01
    },
    {
      "url": "./samples/viola_D.mp3",
      "baseFreqHz": 293.66
    },
    {
      "url": "./samples/viola_A.mp3",
      "baseFreqHz": 440.01
    }
  ],
  "cello": [
    {
      "url": "./samples/cello_C.mp3",
      "baseFreqHz": 65.41
    },
    {
      "url": "./samples/cello_G.mp3",
      "baseFreqHz": 98.02
    },
    {
      "url": "./samples/cello_D.mp3",
      "baseFreqHz": 146.82
    },
    {
      "url": "./samples/cello_A.mp3",
      "baseFreqHz": 220.01
    }
  ],
  "flute": [
    {
      "url": "./samples/flute_A3.mp3",
      "baseFreqHz": 440.02
    },
    {
      "url": "./samples/flute_A4.mp3",
      "baseFreqHz": 880.16
    }
  ],
  "clarinet": [
    {
      "url": "./samples/clarinet_F3.mp3",
      "baseFreqHz": 350.17
    },
    {
      "url": "./samples/clarinet_Bb3.mp3",
      "baseFreqHz": 466.58
    },
    {
      "url": "./samples/clarinet_F4.mp3",
      "baseFreqHz": 699.79
    }
  ],
  "oboe": [
    {
      "url": "./samples/oboe_F3.mp3",
      "baseFreqHz": 349.73
    },
    {
      "url": "./samples/oboe_Bb3.mp3",
      "baseFreqHz": 466.73
    },
    {
      "url": "./samples/oboe_F4.mp3",
      "baseFreqHz": 699.59
    }
  ],
  "saxophone": [
    {
      "url": "./samples/sax_Bb2.mp3",
      "baseFreqHz": 233.08
    },
    {
      "url": "./samples/sax_Bb3.mp3",
      "baseFreqHz": 466.23
    }
  ]
};

/**
 * 取得所有取樣 URL（供 Service Worker 預先離線快取）
 */
export function getAllSampleUrls() {
  return Object.values(SAMPLE_MANIFEST).flatMap((list) => list.map((item) => item.url));
}

/**
 * 依樂器與目標頻率選出最接近的真實錄音取樣，並計算精確 playbackRate
 */
export function pickBestSample(instrumentId, targetHz) {
  const list = SAMPLE_MANIFEST[instrumentId];
  if (!list || list.length === 0) return null;

  let best = list[0];
  let bestDist = Infinity;
  for (const item of list) {
    const dist = Math.abs(Math.log2(targetHz / item.baseFreqHz));
    if (dist < bestDist) {
      bestDist = dist;
      best = item;
    }
  }

  return {
    url: best.url,
    baseFreqHz: best.baseFreqHz,
    playbackRate: targetHz / best.baseFreqHz,
  };
}
