# 派工 #18 第 239 批：願望詳情對話框

390px 訪客：兩次放大啟用只開一個圖窗，Escape 返回原願望；核對原許願者入口，不進個人頁。980px 模擬本人：備註保留空白、符號和換行；空名稱被拒，取消後只顯示原已讀內容。390px 模擬本人：刪除只開指定願望的警告，取消後願望仍在。沒有保存、刪除、進外部連結或驗正式權限。

在 `client/` 執行：

```sh
QA_PORT=4539 QA_EVIDENCE=/tmp/dispatch18-b239 \
node --test qa/wishlist-item-modal-boundaries-mock.e2e.mjs
```

可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。只用本機合成帳號、假 GET 和合成圖；截圖前清除 Email。不改產品程式。
