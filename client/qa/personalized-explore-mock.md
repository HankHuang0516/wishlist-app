# 探索的願望推薦與一般動態（#18 第 108 批）

在 `client` 準備依賴與 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4408 node --test qa/personalized-explore-mock.e2e.mjs
```

可設定 `QA_EVIDENCE` 及 `CHROMIUM_PATH`。只使用 127.0.0.1 合成身分與假 GET，不登入、不編輯願望或寫入資料。

- 已登入的合成狀態：推薦請求走獨立路由，分別標示符合願望和符合預算。
- 推薦讀回空結果時，可由分類回一般探索，不會誤以為整站沒有商品。
- 推薦慢回應期間切回最新上架；舊回應不應覆蓋目前列表。
