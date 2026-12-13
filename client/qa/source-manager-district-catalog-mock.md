# 第 198 批：來源管理的南部與東部行政區

從已備妥 Vite、Playwright 與 Chromium 的 `client/` 執行：
```sh
QA_PORT=4498 node --test qa/source-manager-district-catalog-mock.e2e.mjs
```
可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 980px：臺中市換成臺南市，清掉原行政區，選項完整換成臺南。
- 390px：高雄旗津與屏東琉球各綁定自己的縣市，選區沒有地理請求。
- 980px：花蓮與臺東的選單分開，切到臺東才有綠島與蘭嶼。
- 逐組對照固定基準的 166 個行政區選項，並確認地標、地址、座標不自動填入。不是對現行官方行政區的稽核。

只用本機假管理狀態 GET；無保存、登入、定位、上架或外連。
