# 手動刊登：訪客、私人照片讀取與地點同意

從 `client` 執行 `node --test qa/manual-listing-read-consent-mock.e2e.mjs`。需本機 Vite 相依套件、Playwright 與 Chromium；可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 和 `CHROMIUM_PATH`。

- 390px：訪客登入連結保留手動刊登返回路徑，不讀照片、不顯示草稿表單。
- 390px：假 503 並不清除使用者新填的文字；手動重讀私人照片後，文字仍在，售價可以先留白。
- 980px：未填售價與地點維持未設定，預覽同時列出面交及寄送；未勾選則不顯示地圖。沒有真的刊登。

只用本機合成資料與假 GET，不使用真定位、不上傳、不儲存或發布。
