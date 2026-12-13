# 第 202 批：檢舉原回執與審核狀態

從已備妥 Vite、Playwright 和 Chromium 的 `client/`：
```sh
QA_PORT=4502 node --test qa/listing-report-receipt-read-mock.e2e.mjs
```
可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 390px：假回執查不到時不當作取消，保留原資料；開放棄預覽後返回，不送出放棄或重送。
- 980px：合成收件有完整案件時，收到回執不代表商品下架。
- 390px 英文：收到最小操作回執但沒有案件資料，不補造案件，也不當成撤回或下架。

只用隔離合成帳號、暫存及本機假 GET。不檢舉、不放棄、不寫入、不連外。
