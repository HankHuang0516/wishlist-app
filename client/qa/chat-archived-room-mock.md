# 本機 mock E2E：封存聊天室歷史（#18）
在 `client/` 安裝 Playwright／Chromium 及專案相依套件後：
`node --test qa/chat-archived-room-mock.e2e.mjs`。
可設 `QA_PORT`（預設 4227）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

390／980px：封存聊天室用合成對話與已讀訊息。驗較早訊息游標和順序、503 時歷史保留，以及成功空態。封存時不可傳訊或補圖，不提供面交或封鎖操作。只發本機假 GET，不輸入、傳送、標已讀或連外。
