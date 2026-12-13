# 舊探索連結及公開來源數（#18 第 106 批）

在 `client` 準備依賴和 Playwright Chromium 後：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4406 node --test qa/legacy-explore-count-mock.e2e.mjs
```

可指定 `QA_EVIDENCE`、`CHROMIUM_PATH`。全部只用 127.0.0.1 合成 GET，不登入、不讀真商品、不聯絡賣家。

- 舊探索訪客頁顯示經確認的公開來源數；點擊進新版探索，返回保留舊路徑；登入入口保留本機探索目的地。
- 停用、字串計數或小數不被當成公開統計。
- 舊版來源與外部商品單件連結通往各自詳情；重複商品參數不任選、不開任何商品。
