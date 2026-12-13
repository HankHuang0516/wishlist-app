# 聊天收件匣：分頁失敗保留已讀資料

在 client 安裝依賴與本機 Playwright/Chromium 後執行：

```sh
node --test qa/chat-inbox-pagination-and-status-mock.e2e.mjs
```

`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 可指定本機安裝，`QA_PORT` 預設 4432，`QA_EVIDENCE` 指定輸出資料夾。

- 390px：連按「載入較早的聊天」只送一次 GET；第二頁假 503 留住第一頁，重讀仍使用同一個分頁游標。
- 980px：來源對話重新讀取只在完整分頁成功後替換內容。第二頁假 503 保留舊來源與獨立的商品聊天。
- 980px：分辨已封鎖、停止刊登、封存帳號與尚未留言；沒公開的狀態不顯示合成舊摘要，未讀數仍可由按鈕名稱判斷。

只跑本機 Vite 及合成 GET。沒有進入聊天室、自動標已讀、改封鎖狀態、送訊息或連外；不驗證正式資料。
