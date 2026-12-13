# 派工 #18 第 230 批：帳號刪除確認表單（僅本機 mock）

在 390 與 980px 驗證：空白密碼不能確認、鍵盤輸入在 1024 字元處截斷；確認短語接受最多 20 字元，空白、前後空白、符號和表情不會通過比對；精確短語才打開原生警告，取消後保留表單、不建立原操作、不發請求。沒有測試刪除是否成功，也沒有接觸實際帳號。

在 `client/` 內用已安裝的 Playwright 執行：

```sh
QA_PORT=4530 QA_EVIDENCE=/tmp/dispatch18-b230 \
node --test qa/account-deletion-confirmation-boundaries-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 和 `PLAYWRIGHT_MODULE` 指定本機測試工具。帳號、密碼、盤點及回應均為合成；端點只允許本機假 GET，原生確認一律取消。截圖擷取前清除 Email。沒有改產品程式。
