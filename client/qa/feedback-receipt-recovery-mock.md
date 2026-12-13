# 第 196 批：匿名意見回饋回執與通知狀態

在已備妥 Vite、Playwright 與 Chromium 的 `client/` 執行：
```sh
QA_PORT=4496 node --test qa/feedback-receipt-recovery-mock.e2e.mjs
```
可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 390px：只讀回執 404，暫時關閉保留原內容與編號；重開查回同一收件，清除測試暫存，且不把交付郵件服務說成收件匣送達。
- 980px：假 503 後手動只查原回執；已保存和通知未確認要分開顯示。
- 390px：瀏覽器暫存的合成內容不合格式，重讀仍停用送出，不發 API 請求。

合成 Email 也會在截圖遮蔽。只有本機假 GET，沒有提交表單、寄信、外連或接觸正式資料。
