# 朋友頁：短視窗的公開資料／願望往返
在 `client/` 裝好相依套件與 Playwright Chromium：
```sh
QA_PORT=4557 QA_EVIDENCE=.qa-artifacts/social-short-route-roundtrip \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/social-short-route-roundtrip-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。只用本機合成使用者、關係和願望，封鎖非 GET 與外連。

- 390×510 搜尋結果：從六人中的最末列開啟公開資料及公開願望，兩個入口都命中正確對象。
- 980×510 追蹤清單：同樣捲到最末列開啟兩個入口，核對對象與頁面不同。
- 每次瀏覽器「上一頁」都回到原朋友頁網址（含查詢參數）。返回後由測試重新執行搜尋或切回追蹤，不把原搜尋結果或頁籤自動復原算通過。
