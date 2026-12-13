# 刊登頁：短視窗裡的照片、分享和返回
從 `client` 執行：
```sh
QA_PORT=4552 QA_EVIDENCE=.qa-artifacts/public-listing-short-actions \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/public-listing-short-actions-mock.e2e.mjs
```
可用 `CHROMIUM_PATH`。只用本機合成 GET、SVG 和分享視窗替身，沒有連外、沒有寫入或真的分享。

- 390×510：從頁尾捲回照片。滑鼠長按時不先換頁，放開才切換；短按也只切一張。驗的是 Web 滑鼠，不是手機長按手勢。
- 390×510：手動分享會顯示帶版本的連結；取消假分享視窗不開手動預覽。從商品頁去賣場提示，再返回仍是原商品網址。
- 980×220：短視窗捲回暫時錯誤的重讀鍵，按一次後恢復商品，503 未當成下架。
