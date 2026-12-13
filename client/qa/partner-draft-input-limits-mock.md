# 派工 #18 第 243 批：合作意向草稿的欄位上限

390px／980px 在本機表單驗證：樣本網址和合作說明初始都是空白；用鍵盤輸入驗證各自 1,500 與 1,000 字元上限；網址編碼、符號、表情和換行留在草稿。100 萬件是表單允許的上限；同意連切兩次回到未勾選。不提交、不聯絡、不授權，也不開啟樣本網址。

在 `client/` 執行：

```sh
QA_PORT=4543 QA_EVIDENCE=/tmp/dispatch18-b243 \
node --test qa/partner-draft-input-limits-mock.e2e.mjs
```

可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。本機頁面禁止 API、外連與非 GET；截圖前清除可見 Email。未改產品。
