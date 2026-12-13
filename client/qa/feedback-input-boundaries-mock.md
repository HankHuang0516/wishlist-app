# 派工 #18 第 242 批：訪客回饋表單輸入界線

在 390px 與 980px 檢查英文支援頁的訪客回饋視窗：任一欄留空或只含空白時不得送出；用瀏覽器鍵盤輸入驗信箱 254 字元、內容 5000 字元上限。合成信箱的加號與回饋中的標點、換行、表情符號留在草稿。不按送出、不產生收件、不寄信，也不驗帳號或實際送達。

在 `client/` 執行：

```sh
QA_PORT=4542 QA_EVIDENCE=/tmp/dispatch18-b242 \
node --test qa/feedback-input-boundaries-mock.e2e.mjs
```

可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。本機頁面拒絕 API、連外與所有非 GET；截圖前從畫面移除 Email，並檢查可見文字及欄位沒有 @。不改產品。
