# 派工 #18 第 240 批：本人願望清單的標題列與草稿

390px 在本機合成清單連按編輯只開一個表單。以鍵盤切換公開草稿，按 Escape 後重開仍是已確認的私有狀態，舊名稱與說明不變。980px 以空白名稱連按儲存，仍留在表單且完全不送出。390px 連按刪除只開一個列名的警告，取消保留清單和願望。雙啟用以同一事件回合的兩次 click 模擬。

在 `client/` 執行：

```sh
QA_PORT=4540 QA_EVIDENCE=/tmp/dispatch18-b240 \
node --test qa/wishlist-header-draft-boundaries-mock.e2e.mjs
```

可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。只用本機假帳號、假資料與假 GET；不保存、不刪除、不變更公開性、不連外。不改產品，截圖前清除 Email。

發現（不計呈現 PASS）：980px 下空白名稱的錯誤提示出現在編輯對話框外，也在遮罩後（提示中心命中的是其他元素）。`result.json` 的 `feedbackObservation` 分別記錄提示是否在對話框內、提示中心是否命中提示。功能列只計擋下送出，不把這個版面算通過。
