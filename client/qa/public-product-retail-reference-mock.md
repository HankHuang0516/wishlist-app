# 公開商品：原價參考與比價文案（#18 第 100 批）

在 `client` 安裝依賴與 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4400 node --test qa/public-product-retail-reference-mock.e2e.mjs
```

可設定 `CHROMIUM_PATH` 和 `QA_EVIDENCE`。只使用 127.0.0.1 合成 GET；外部網址只讀屬性，不開啟。

- 390px：商品售價與參考原價分開列示；確認規格、來源、資料期、查核日與關閉操作。
- 980px：免費、同價、高於參考原價分開顯示；免費商品在參考視窗保持 NT$ 0。
- 390px：接近原價與低於 0.1 折不混淆；未驗證幣別單位或無效查核日不顯示比較，商品照常呈現。
