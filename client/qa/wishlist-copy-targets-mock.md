# 公開願望清單：「加入我的清單」目的地預覽

在 client 安裝專案相依、本機 Playwright 和 Chromium 後執行：

```sh
node --test qa/wishlist-copy-targets-mock.e2e.mjs
```

`PLAYWRIGHT_MODULE` 和 `CHROMIUM_PATH` 可指定本機安裝，`QA_PORT` 預設 4433，`QA_EVIDENCE` 指定證據資料夾。

- 390px：讀取中停用操作，假 503 不當成空清單，只有重讀成功且回傳空值才顯示沒有可用清單。
- 980px：滿額目的地不能選；尚有空間的可選，但不送出。Esc 關閉後再開會讀回新容量，不沿用前次選擇。
- 390px 訪客：打開登入頁，確認 `next` 是原公開清單；不讀本人清單，也不登入。

只接收合成 GET。沒有複製、建立願望、改帳號或連外。
