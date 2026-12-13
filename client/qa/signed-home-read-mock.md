# 本機 mock E2E：登入首頁的願望配對與好友生日（#18）
在已安裝 Playwright／Chromium 和專案相依套件的 `client/`：
`node --test qa/signed-home-read-mock.e2e.mjs`。
可指定 `QA_PORT`（預設 4224）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

390／980px：全合成願望與好友；核對預算、配對理由、展開與收合、好友顯示名和日期，以及配對和生日各自的載入、503 與重讀空態。只讀本機假資料，不開外部商品、寄送通知、聯絡或寫入。無真實帳號、生日與憑證。
