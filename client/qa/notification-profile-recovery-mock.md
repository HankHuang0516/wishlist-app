# 通知設定：行銷郵件偏好與帳號設定回執

從 client 執行（需已安裝專案相依、Playwright 與 Chromium）：

```sh
node --test qa/notification-profile-recovery-mock.e2e.mjs
```

可用 `PLAYWRIGHT_MODULE` 與 `CHROMIUM_PATH` 指向本機安裝，`QA_PORT` 預設 4431，`QA_EVIDENCE` 指定證據資料夾。

- 390px：合成帳號資料尚未讀完時，仍能看到獨立的 App 通知偏好；行銷郵件不先顯示「不接收」，讀回才顯示後台確認值。
- 980px：預植本機合成回復紀錄；假 503 保留原操作並鎖住行銷開關，查核同一回執得到衝突時，顯示後台目前值而非自動重送。
- 390px：打開安全取消說明後選擇保留，沒有送出停止操作；同一個瀏覽器重開只查核既有回執。

只連 Vite loopback，所有 API 都是合成 GET，不測寄信、推播、正式帳號或寫入。不按「確認停止原操作」或「重試同一儲存操作」。
