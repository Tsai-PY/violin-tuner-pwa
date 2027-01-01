# 小提琴調音器 PWA（Violin Tuner PWA）

打開網頁就能用的小提琴四弦（**G3 / D4 / A4 / E5**）即時麥克風調音器。免安裝 App、免註冊、支援離線使用，**聲音只在裝置上即時分析，不錄音、不上傳、不存檔**。

## 主要功能
- **YIN 即時音高辨識**：搜尋範圍 `150–800 Hz`，關閉 `echoCancellation / noiseSuppression / autoGainControl`，含中位數＋EMA 平滑與 G 弦泛音防護。
- **自動辨弦＋手動鎖弦**：自動偵測最近空弦，或點選 `G / D / A / E` 鎖定目標弦；內建 `A → D → G → E` 建議調音順序與進度勾選。
- **半圓指針＋兒童友善色條＋方向提示**：`-50 ~ +50 cents` 刻度、紅黃綠漸層色條、實測 Hz / cents 數字與「轉緊／放鬆弦鈕」方向文字提示。
- **基準音 A4 可調**：`415–466 Hz`（預設 `440 Hz`，提供 `440 / 442 / 443` 快捷鍵），四弦依等比公式同步換算。
- **參考音播放**：四泛音柔和合成（可選 3 秒／持續、音量可調），播放時自動暫停麥克風辨識避免回授誤判。
- **完整 PWA 支援**：`manifest.webmanifest`、Service Worker 離線快取與「有新版，點此更新」提示、Android 安裝與 iOS 加入主畫面教學、Wake Lock 螢幕不熄。

## 本機開發與測試
```bash
# 執行 DSP 與樂理單元測試
node tests/dsp.test.mjs

# 啟動本機預覽伺服器
python -m http.server 4173
```
