# API 展示：語言、權限說明與複製狀態
從 `client/` 執行（請先裝原有相依套件和 Playwright）：
```sh
QA_PORT=4466 QA_EVIDENCE=.qa-artifacts/api-showcase-permissions \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/api-showcase-permissions-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。剪貼簿只使用瀏覽器記憶體中的測試替身，不會讀寫系統剪貼簿、測試文件列出的 API 或取得金鑰。
- 英文桌機：三種使用情境用各自的提示說明權限；送禮卡不提供站內付款或配送按鈕。
- 英文手機：只複製本機的 API 端點，不含帳密；個人指令僅交給信任工具。
- 繁中手機：複製尚未完成時進文件頁，完成通知不會跟到文件頁；回上一頁也不把舊複製狀態帶給新的畫面。
