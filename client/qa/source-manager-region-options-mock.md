# 第 191 批：來源私人草稿的縣市／行政區

從已備妥 Vite、Playwright 和 Chromium 的 `client/` 執行：
```sh
QA_PORT=4491 node --test qa/source-manager-region-options-mock.e2e.mjs
```
可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 980px：新竹市和新竹縣各只列出自己的行政區。
- 390px：連江縣換成金門縣，行政區清空並換成金門的選項。
- 980px：嘉義市和嘉義縣的選項分開；清除縣市時行政區回到「待核實」。
- 逐組核對 46 個行政區選項。選區後不猜公共地標、地址或座標。

只驗本機來源管理草稿中的選項，不驗當前官方行政區清冊或任何真實位置。假管理狀態只有本機 GET；不登入、不觸發地理查詢、不保存或上架。
