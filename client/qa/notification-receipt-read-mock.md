# 通知偏好：只讀原回執（#18 第 98 批）

在 `client` 安裝依賴與 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4398 node --test qa/notification-receipt-read-mock.e2e.mjs
```

可用 `CHROMIUM_PATH`、`QA_EVIDENCE` 指定瀏覽器與證據目錄。只用 127.0.0.1 及合成 GET。待確認操作預先放在獨立測試瀏覽器的本機儲存，不送出或重試通知變更。

- 有合成舊操作時唯讀查核，503 保留舊偏好且控制停用；回執確認後才呈現已確認偏好。
- 格式錯誤的 200 回應不會當成預設偏好；重讀有效資料後才呈現控制。
- 訪客只看登入返回連結，不讀取帳號資料。
