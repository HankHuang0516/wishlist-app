# 派工 #18 第 234 批：載入、照片與帳號操作的進版日誌

用 390px、980px 核對 14 張版本卡。首開速度、來源位置與照片、行銷示意圖與原照、原付款平台、重新登入、願望滿額及面交摘要的說明須各在自己的版本；檢查日期、類型、順序和文字不超出卡片。45 列只計靜態日誌，不代表效能、付款、帳號操作或其他所述功能已通過。

在 `client/` 內執行：

```sh
QA_PORT=4534 QA_EVIDENCE=/tmp/dispatch18-b234 \
node --test qa/changelog-read-and-preview-history-mock.e2e.mjs
```

可用 `CHROMIUM_PATH`、`PLAYWRIGHT_MODULE` 指定本機工具。無 API、無外連、無寫入，截圖前清除 Email。未改產品。
