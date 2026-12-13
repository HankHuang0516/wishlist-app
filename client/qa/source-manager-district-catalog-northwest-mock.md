# 第 199 批：來源管理的北部與中部行政區

從已備妥 Vite、Playwright 與 Chromium 的 `client/` 執行：
```sh
QA_PORT=4499 node --test qa/source-manager-district-catalog-northwest-mock.e2e.mjs
```
可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 390px：臺北、新北選單分開，換縣市不保留原區。
- 980px：苗栗、彰化的鄉鎮市選項各自匹配，前一縣市的選單不留在下一個。
- 980px：南投、雲林的行政區選單各自完整，選區不代填地址、地標或座標。
- 對照固定基準，核對六縣市共 118 個行政區選項。不驗現行官方清冊。

只有本機假管理狀態 GET；沒有登入、保存、刊登、定位或外連。
