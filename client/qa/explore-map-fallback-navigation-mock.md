# 探索地圖：短視窗、回列表及底圖說明
從 `client/` 執行：
```sh
QA_PORT=4559 QA_EVIDENCE=.qa-artifacts/explore-map-fallback-navigation \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/explore-map-fallback-navigation-mock.e2e.mjs
```
需要專案依賴及 Playwright Chromium，可指定 `CHROMIUM_PATH`。測試固定無 WebGL、使用假底圖樣式和本機合成 GET，不下載線上圖磚。

- 390×490 無公開位置、980×490 沒有符合商品：確定是不同提示。捲回各自的列表鍵，滑鼠長按放開才轉頁，短按也能開；上一頁回同樣的地圖條件。
- 390×490：底圖不可用時，捲回雙擊說明只開一個視窗，無法執行底圖／排列操作；關閉後返回焦點及原篩選，不再讀取商品。
