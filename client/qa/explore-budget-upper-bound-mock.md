# 派工 #18 第 245 批：探索預算的上限與取消

980px 驗證最低與最高金額空白有效，並可同設為 99,999,999 元而不被截斷，原查詢字保留。390px 分別超過一元時，瀏覽器拒絕套用且不讀商品。連續兩次選「千元以下」或「不限」只改表單草稿；按 Escape 後，原本套用的 1,000–5,000 元區間保持不變。

在 `client/` 執行：

```sh
QA_PORT=4545 QA_EVIDENCE=/tmp/dispatch18-b245 \
node --test qa/explore-budget-upper-bound-mock.e2e.mjs
```

可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。只查本機合成商品的假 GET，不連正式站、不寫入、不改產品。截圖前清除可見 Email。
