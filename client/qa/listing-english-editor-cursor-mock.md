# 英文我的商品：訪客、編輯欄位與分頁游標

從 `client` 執行 `node --test qa/listing-english-editor-cursor-mock.e2e.mjs`。需本機 Vite 相依套件、Playwright 和 Chromium，可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 與 `CHROMIUM_PATH`。

- 390px：訪客只看登入提示，連結保留返回我的商品路徑。
- 980px：先後查看不同商品的編輯器，名稱、說明和售價不串用，免費售價為 0；只檢查移除警示，不觸發。
- 390px：下一頁假 400 導致游標失效時保留第一頁；手動重新載入從第一頁讀取新內容，不沿用游標。

只有本機合成資料與假 GET；不編輯、移除、刊登或連外。

Chromium 148 的編輯器會在沒有已選位置時也掛載地點選擇地圖（以台灣預設中心供選點）。測試攔截匯入的圖層樣式，替換成完全由 127.0.0.1 供應的假 PNG 圖磚；不依賴圖磚 CDN、WebGL 是否可用或真定位。未知外部請求仍會使測試失敗。
