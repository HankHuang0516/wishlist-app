# 我的商品：本機期限日曆 QA（#18 第 86 批）

在 `client` 下執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4306 node --test qa/listing-expiry-calendar-mock.e2e.mjs
```

需先安裝 client 依賴與 Playwright Chromium；也可用 `CHROMIUM_PATH` 指定既有 Chromium。`QA_EVIDENCE` 可指定截圖和記錄目錄。測試只使用 127.0.0.1 的 Vite 及合成 GET；瀏覽器攔截其他請求，不上傳、不改商品、不連正式站。

- 地區 zh-TW／390px：確認最早可選日期、月份及星期等標示，換月不改日期。
- 方向鍵不可越過最早日期；Enter 才選取。確認畫面只預覽，不按最後的確認按鈕。
- Escape 關閉且還原焦點；日期清空時顯示欄位提示，不進入確認畫面。
