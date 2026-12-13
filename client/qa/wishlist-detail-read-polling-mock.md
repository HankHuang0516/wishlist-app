# 派工 #18 第 237 批：願望清單詳情讀取與輪詢

390px、980px 假 GET：初次讀取、401、403 都不是空清單；有效的成功空陣列才顯示空清單。模擬網路及頁面狀態：離線或藏到背景時送不出新輪詢，回到前景並上線後恢復；待處理項結束時停止輪詢。輪詢 503 保留舊資料、停止自動讀，按重讀成功才更新。用兩筆重疊假回覆證明舊輪詢最後到也不蓋掉新版。這不驗實際登入、權限或網路切換。

在 `client/` 內執行：

```sh
QA_PORT=4537 QA_EVIDENCE=/tmp/dispatch18-b237 \
node --test qa/wishlist-detail-read-polling-mock.e2e.mjs
```

可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。只用合成清單、假 GET、模擬時鐘；不進正式環境、不寫入、不改產品。截圖前移除 Email。
