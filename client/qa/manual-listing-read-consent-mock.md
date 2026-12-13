# 手動刊登：訪客、私人照片讀取與地點同意

從 `client` 執行 `node --test qa/manual-listing-read-consent-mock.e2e.mjs`。需本機 Vite 相依套件、Playwright 與 Chromium；可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 和 `CHROMIUM_PATH`。

- 390px：訪客登入連結保留手動刊登返回路徑，不讀照片、不顯示草稿表單。
- 390px：假 503 並不清除使用者新填的文字；手動重讀私人照片後，文字仍在，售價可以先留白。
- 980px：未填售價與地點維持未設定，預覽同時列出面交及寄送；未勾選則不顯示地圖。沒有真的刊登。

只用本機合成資料與假 GET，不使用真定位、不上傳、不儲存或發布。

Mac Chromium 148 審查發現：390px「新增私人照片」和 980px 預覽「可面交 可寄送」會被浮動動作列遮擋。此處新增檢測按鈕／文字區域的命中點，保留原畫面與置中後近照；功能情境的 Node 測試成功不代表這兩項通過。報告另列發現、不計 PASS，未改 App。
