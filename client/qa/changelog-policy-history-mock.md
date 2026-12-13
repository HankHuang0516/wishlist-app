# 派工 #18 第 233 批：進版日誌的歷史說明

在 390px 和 980px 核對 14 張版本卡片的版本、日期、類型和排序，確認標題及每句說明留在自己的版本、文字未超出卡片。涵蓋贈物通知與抽籤、不同來源的代問說明、公開分享相容性、登入畫面，以及探索與首頁更新。38 列只計進版日誌的呈現，**不代表所述功能、對外代問或正式部署已驗證**。

在 `client/` 內執行：

```sh
QA_PORT=4533 QA_EVIDENCE=/tmp/dispatch18-b233 \
node --test qa/changelog-policy-history-mock.e2e.mjs
```

可用 `CHROMIUM_PATH`、`PLAYWRIGHT_MODULE` 指定本機工具。禁止 API、外連和非 GET，截圖前清除 Email。不改產品。
