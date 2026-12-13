# #18 第 140 批：帳號恢復頁送出前
在 `client/` 安裝既有相依與 Playwright Chromium 後：
```sh
QA_PORT=4440 node --test qa/account-recovery-preflight-mock.e2e.mjs
```
可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定本機版本；`QA_EVIDENCE` 指定輸出。

- 390px：重設密碼頁只顯示單一無效測試佔位值，兩個密碼欄留空，沒有發請求。
- 980px：用鍵盤切換顯示或隱藏新密碼，另一欄獨立且仍遮蔽。
- 390px：兩個驗證連結佔位值同時存在時，輸入欄保持空白；可前往重寄頁，但不寄信。
- 只跑本機頁面；每項皆無 API 請求、外連、帳密輸入、驗證、重設或寄信。
