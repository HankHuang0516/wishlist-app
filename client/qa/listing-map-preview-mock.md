# 我的商品：地圖顯示預覽（#18 第 87 批）

在 `client` 下，安裝 client 依賴和 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4387 node --test qa/listing-map-preview-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 指定既有瀏覽器，`QA_EVIDENCE` 指定截圖／記錄目錄。只使用 127.0.0.1 的 Vite 與合成 GET，其他網路請求一律攔截。不按最終確認、不取裝置定位、不改商品。

- 390px：未顯示商品的預覽說明約 2 公里及不是即時定位；Escape 取消。
- 980px：停止顯示預覽說明保留商品、聊天與公開頁資訊；按取消後仍顯示原狀。
- 390px：舊資料即使時間等於刊登結束，無該旗標時仍顯示台灣時間，不顯示「到刊登結束」。
