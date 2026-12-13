# 第 197 批：合作意向回執與本機清理

在已備妥 Vite、Playwright 與 Chromium 的 `client/` 執行：
```sh
QA_PORT=4497 node --test qa/partner-receipt-cleanup-mock.e2e.mjs
```
可設定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 980px 英文：讀回成功但模擬本機清理失敗，保留收據，只提供重試清理。清理成功後不再讀或重送原操作。
- 390px 繁中：假 503 保留原始欄位（含 0 件及多行說明），表單保持不可修改或提交；只查原收件。
- 390px 英文：已保存但通知未確認時，保留收件編號與回覆說明，沒有提交表單或開啟聯絡連結。

合成 Email 和頁面上的聯絡信箱連結都遮蔽。只用本機假 GET；無寄信、提交、外連或正式帳號。清理的是隔離瀏覽器裡的測試暫存。
