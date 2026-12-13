# 批次刊登：照片辨識的唯讀狀態

從 client 執行（已在本機裝好專案相依、Playwright 與 Chromium）：

```sh
node --test qa/batch-ai-readonly-mock.e2e.mjs
```

可用 `PLAYWRIGHT_MODULE` 指向已安裝的 Playwright、`CHROMIUM_PATH` 指向本機 Chromium、`QA_PORT` 指定未使用的 loopback 埠（預設 4428）。`QA_EVIDENCE` 可指定日誌與截圖位置。正式測試前會先暖機。

- 390px：帳號不開放辨識仍能手填私人草稿，拍攝與選圖入口保留，但測試不選檔。
- 980px：已嘗試兩次仍顯示「重新辨識」；三次後保留手填而不提供第四次。未嘗試的草稿仍顯示「AI 辨識」。
- 390px：佇列第一次讀取模擬 503，後續唯讀查核顯示前面還有兩張、約兩分鐘，最後到達次數上限仍保留草稿。

只用假帳號、像素圖、Vite loopback 與攔截的 GET。測試不按辨識鍵、不上傳、不中途刊登，不驗證真實模型、計費、相機或後台寫入。
