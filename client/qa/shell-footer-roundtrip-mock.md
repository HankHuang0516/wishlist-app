# 派工 #18 第 241 批：匿名頁尾與頁首導覽往返

在 390px 從頁尾進隱私、支援頁，從頁首進登入表單；在 980px 從頁尾進帳號刪除說明及合作頁。每個入口檢查至少 44×44 CSS px、中心可命中、僅新增一筆歷史；按瀏覽器返回後核對原頁完整網址與歷史位置。這是入口驗證，不登入、不刪除帳號、不啟動支援通訊、不送出合作表單。沒有 API 和外連。

在 `client/` 執行：

```sh
QA_PORT=4541 QA_EVIDENCE=/tmp/dispatch18-b241 \
node --test qa/shell-footer-roundtrip-mock.e2e.mjs
```

可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。截圖前移除 Email。不改產品。
