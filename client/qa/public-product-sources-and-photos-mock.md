# 公開商品：來源、照片備援及人氣說明（#18 第 101 批）

在 `client` 準備依賴與 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4401 node --test qa/public-product-sources-and-photos-mock.e2e.mjs
```

可設定 `CHROMIUM_PATH`、`QA_EVIDENCE`。只用 127.0.0.1 合成 GET；不開原始來源、不登入、不寫入。

- 390px：Facebook 原文與一般原始來源區分；合成長網址不撐寬頁面。
- 390px：第一張故意回傳不可解碼的 SVG，顯示備援；第二張可解碼，切回第一張仍正確顯示備援。
- 980px：人氣說明不把 Wishlist 統計當原平台人氣或庫存；關閉後回到原按鈕，訪客喜歡只進本機登入頁。
