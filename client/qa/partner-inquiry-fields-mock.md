# 合作意向：表單邊界與本機恢復
從已安裝相依套件的 `client/` 執行：
```sh
QA_PORT=4467 QA_EVIDENCE=.qa-artifacts/partner-inquiry-fields \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/partner-inquiry-fields-mock.e2e.mjs
```
可以用 `CHROMIUM_PATH` 指定 Chromium。瀏覽器使用隔離的合成表單；截圖遮蔽信箱連結。沒有按送出、呼叫 API、寄信、連外或使用正式資料。
- 390px：不提交地檢查瀏覽器表單有效性：必填、Email 格式、數量負數／小數／過高、0 和同意欄。
- 980px：英文介面區分選填網站與樣本、售出撤回方式，以及不代表圖文或 AI 授權的聯絡同意。
- 390px：模擬瀏覽器第一次讀不到恢復資料，輸入唯讀且送出停用；明確重讀後解鎖，不自動送出。
