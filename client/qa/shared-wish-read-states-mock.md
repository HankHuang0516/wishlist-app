# 分享願望：讀取狀態與零預算（#18 第 110 批）

在 `client` 準備依賴和 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4410 node --test qa/shared-wish-read-states-mock.e2e.mjs
```

可設定 `QA_EVIDENCE`、`CHROMIUM_PATH`。全程只讀 127.0.0.1 自造回應；分享代碼、身分與願望都是合成資料，未真正登入、分享或寫入。

- 讀取中、暫時失敗、正式回傳找不到各自區分；不合格式的回應不顯示額外欄位。
- 無效分享地址不發讀取；404 可以手動重新載入。
- 合成登入身分也匿名讀分享內容；TWD 0 與未設定預算分開顯示。
