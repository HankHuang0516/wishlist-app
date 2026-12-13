# 我的商品：英文狀態與唯讀操作
從 `client/` 使用既有 Vite、Playwright 與 Chromium：
```sh
QA_PORT=4474 QA_EVIDENCE=.qa-artifacts/listing-localized-tabs \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/listing-localized-tabs-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。只使用本機假 GET 和合成商品，不更改刊登、開啟外部連結或連外。
- 390px：草稿和待確認列在同一頁籤但標示不同；未填價與免費贈送不同；開合詳情不讀額外商品清單。
- 980px：已保留顯示恢復在售與標記售出；Esc 收起選單，焦點回原按鈕。已過期顯示延長期限，不顯示編輯。
- 980px：已售出、已移除的商品保留原商品網址與停刊提示，不提供編輯、標售、移除或地圖操作。
