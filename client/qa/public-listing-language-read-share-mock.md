# 英文商品頁：單張照片、限流恢復、複製回執

從 `client` 執行 `node --test qa/public-listing-language-read-share-mock.e2e.mjs`。需已安裝 Vite 相依套件、Playwright 及 Chromium，可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 和 `CHROMIUM_PATH`。

- 390px：單張圖片顯示 1 / 1 且不顯示切換鍵，未具名刊登者仍有正確的站內賣場連結；只寄送且可議價。
- 390px：假 429 是暫時讀不到，不算停止刊登；只有手動重新載入後才取得商品。
- 980px：以記憶體內的剪貼簿替身等候確認；等待時不得重複複製，不先宣告完成。只核對本機合成商品網址和版本。

只使用本機 Vite、假 GET 與合成資料；沒有真剪貼簿、分享、外連或寫入。
