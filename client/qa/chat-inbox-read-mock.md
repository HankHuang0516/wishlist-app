# 本機 mock E2E：聊天收件匣與來源代問（#18）
在已有 Playwright／Chromium 及專案相依套件的 `client/` 執行：
`node --test qa/chat-inbox-read-mock.e2e.mjs`。
可設 `QA_PORT`（預設 4226）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

390／980px 合成會話：測普通聊天分頁、封存提示、未讀標示、來源待核實與兩個清單各自的重讀。留在收件匣，不開聊天室、不標已讀、不聯絡或送件；只能本機假 GET，非 GET、未知端點、實際憑證或外連皆封鎖。
