# 第 200 批：英文合作聯絡人與表單選項

在已備妥 Vite、Playwright 和 Chromium 的 `client/` 執行：
```sh
QA_PORT=4500 node --test qa/partnership-contact-and-options-mock.e2e.mjs
```
可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 390px 英文合作頁和合作意向表單：檢查聯絡人文字是否混入中文，記下畫面和來源行號；不把中文當正確預期，發現不算 PASS。只記錄，不改產品。
- 980px：八個英文分類標籤與對應本機值，選分類時不改更新方式或聯絡同意。
- 390px：四個英文更新方式各自對應本機值；切換不改類別、不填件數、不勾選同意。

不提交、不開名片或郵件、不呼叫 API、不連外。截圖前直接把瀏覽器畫面中的信箱連結改為「Email redacted」、清除信箱欄位文字與原提示，並檢查可見文字和欄位沒有 @ 才拍照；不使用幾何遮罩。只改測試當下的 DOM，不改產品。
