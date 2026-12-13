# 英文聊天收件匣：登入、照片替代與連結狀態

從 `client` 執行 `node --test qa/chat-english-inbox-card-boundaries-mock.e2e.mjs`。需本機 Vite 相依套件、Playwright 與 Chromium，可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 及 `CHROMIUM_PATH`。

- 390px：未登入的聊天室連結保留返回路徑，不查聊天室。
- 980px：商品缺照和停止公開顯示不同替代文字。已停刊卡不再顯示舊聊天摘要。
- 390px：網址同時帶聊天室與來源時不查任一項；收件匣仍可用，返回可清除無效參數。

純本機合成資料及假 GET，無外連、訊息送出或帳號寫入。
