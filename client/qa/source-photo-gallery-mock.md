# 來源照片圖集與完整性（#18 第 109 批）

在 `client` 準備依賴和 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4409 node --test qa/source-photo-gallery-mock.e2e.mjs
```

可設定 `QA_EVIDENCE`、`CHROMIUM_PATH`。來源與座標均為合成資料；圖片和圖磚於瀏覽器請求攔截中即時生成，無對外請求或下載真正原圖。

- 收錄完整不等於本次每張都成功讀取。實際損壞的合成 SVG 會計入失敗，不減少已收錄張數。
- 收錄不完整時分別顯示來源總數、圖的類型與已成功查看數；可點縮圖，上一張／下一張循環。
- 切到另一筆未核對的來源，圖集與已查看數重置，不把未知來源總數當零。
