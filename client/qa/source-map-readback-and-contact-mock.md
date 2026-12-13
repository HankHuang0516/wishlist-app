# 來源線索地圖：限速、選擇與訪客聯絡入口

在 client 安裝相依及本機 Playwright、Chromium 後執行：

```sh
node --test qa/source-map-readback-and-contact-mock.e2e.mjs
```

`PLAYWRIGHT_MODULE` 和 `CHROMIUM_PATH` 可指定本機安裝，`QA_PORT` 預設 4434；`QA_EVIDENCE` 指定證據資料夾。

- 390px：合成 429 的 Retry-After 未到時不能重讀；到期也不自動發請求，手動點擊才讀。
- 980px：選另一筆再用瀏覽器返回，原來源與原文連結一致，地點標明非現貨所在地；不開原站。
- 390px：訪客打開聯絡入口只到站內登入提示，保留所選來源，不發詢問或讀聊天室。

所有資料是合成的。固定圖磚請求由攔截器回傳灰色假圖，無實際連外或寫入。
