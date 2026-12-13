# 刊登頁：訪客聯絡、願望與喜歡的登入入口
在 `client/` 裝好相依套件與 Playwright Chromium：
```sh
QA_PORT=4556 QA_EVIDENCE=.qa-artifacts/public-listing-guest-login-entries \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/public-listing-guest-login-entries-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。僅用本機合成商品、照片與 GET，不登入、不聯絡、不檢舉、不寫入。

- 390×510：下方「登入以聯絡賣家或檢舉商品」在捲動後仍可點。登入網址帶原商品路徑，上一頁保留原網址與版本參數。
- 390×510：加入願望的登入網址帶商品路徑，「喜歡」的登入網址不帶。兩個入口都可捲到並獨立使用，上一頁回原商品。
- 980×510：明示非販售的合成刊登顯示不能購買聯絡或預約面交，不顯示聯絡或檢舉入口。
