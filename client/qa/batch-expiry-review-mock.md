# 批次草稿：共同失效日期與逐件確認
從已安裝 Vite、Playwright 相依套件的 `client/` 執行：
```sh
QA_PORT=4470 QA_EVIDENCE=.qa-artifacts/batch-expiry-review \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/batch-expiry-review-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。兩件商品、位置及日期全為合成資料；只允許本機假 GET。使用隔離瀏覽器暫存保存共同草稿，不按儲存或刊登，不上傳、不查地址。
- 390px：過去日期不能確認商品，紅框、焦點與錯誤訊息指向共同日期。清除後回到不填的預設狀態，不需要開地圖同意。
- 980px：凍結瀏覽器時間，核對相同日期在台灣日末臨界點前後的「新一次確認」結果。
- 980px：瀏覽兩次月份不套用日期；選日期才清除逐件確認及地圖同意，重開仍讀回日期但不恢復勾選。
