# 派工 #18 第 238 批：進版日誌舊版紀錄

390px／980px 核對 20 張版本卡，確認日期、版本與順序，以及早期代問、概略位置、公開清單和收件說明都在自己的版本、文字未超出卡片。47 列只驗日誌呈現，不驗文字所描述的功能，不查實際詢問、刊登或回執資料。

另外記錄 v2.0.443：繁中畫面的「公共地點来源線索」含簡體「来」。這項只記，不將該版兩列計為通過，也不把簡體當成正確的預期文案。重跑會在 result.json 的 observation 顯示是否仍可見。

在 `client/` 執行：

```sh
QA_PORT=4538 QA_EVIDENCE=/tmp/dispatch18-b238 \
node --test qa/changelog-early-october-history-mock.e2e.mjs
```

可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。沒有 API、外連或寫入；截圖前清除 Email，不改產品。
