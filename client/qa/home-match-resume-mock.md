# 首頁：回到分頁重新配對（#18 第 96 批）

在 `client` 安裝依賴和 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4396 node --test qa/home-match-resume-mock.e2e.mjs
```

可用 `CHROMIUM_PATH`、`QA_EVIDENCE` 指定瀏覽器及證據目錄。只用 127.0.0.1 合成 GET；分頁可見事件由測試模擬，不讀真實帳號、不變更資料。

- 回到分頁時只重讀配對一次；多個可見事件不增加重疊請求，成功後更新卡片。
- 不符合願望的合成回應顯示讀取問題，不冒充空清單；檢查快捷入口指向但不開啟。
- 2 月 29 日生日在非閏年使用 3 月 1 日，沒有顯示名稱時用備援文字；生日重讀與配對獨立。
