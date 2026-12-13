# 私人來源登錄：單筆材料預覽
在 `client/` 已備妥 Vite 與 Playwright 後執行：
```sh
QA_PORT=4471 QA_EVIDENCE=.qa-artifacts/source-evidence-single-record \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/source-evidence-single-record-mock.e2e.mjs
```
`CHROMIUM_PATH` 可指定 Chromium。只使用合成 JSON 和 XML（程式生成，不讀正式來源）；頁面只發本機假 GET。沒有登入管理系統、登錄、寫入、發布或外連。
- 980px：單件原件與座標材料符合時，只顯示本機預覽，保留原查核時間、原件雜湊引用和回應的座標來源網址，庫存仍未知。
- 390px：原件雜湊不符與不同商品是不同警告；都不能開始登錄。
- 980px：座標 XML 雜湊不符或缺觀測引用時不預覽；補齊才顯示本機內容。這不是正式收據、地理位置或來源授權的驗收。
