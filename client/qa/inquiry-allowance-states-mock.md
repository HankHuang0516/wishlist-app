# 代問額度與詢問草稿（#18 第 113 批）

在 `client` 準備依賴與 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4413 node --test qa/inquiry-allowance-states-mock.e2e.mjs
```

可設定 `QA_EVIDENCE`、`CHROMIUM_PATH`。只用 127.0.0.1 的合成 GET，不開來源網址，不送出詢問，不扣額度、不購買。

- 假 503 顯示額度未確認，重讀後才顯示已確認的零及週一重置提示。
- 不一致的計數不冒充有效額度；重讀確認尊榮後不顯示免費額度或升級入口。
- 快捷按鈕只填入本機草稿，空白仍不可送出，不送訊。
