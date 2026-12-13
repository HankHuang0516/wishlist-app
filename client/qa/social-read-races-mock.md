# 朋友搜尋及追蹤清單的慢回應（#18 第 112 批）

在 `client` 準備依賴和 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4412 node --test qa/social-read-races-mock.e2e.mjs
```

可指定 `QA_EVIDENCE`、`CHROMIUM_PATH`。只讀 127.0.0.1 的合成帳號資料，沒有登入、追蹤、取消追蹤、聯絡或寫入。

- 舊搜尋未回時改字再搜尋，只顯示新結果。
- 搜尋讀取中清除，晚回應不會填回結果或誤顯空結果。
- 追蹤清單仍在讀取時切回搜尋，再開追蹤清單只顯示新結果，不被晚回應蓋掉。
