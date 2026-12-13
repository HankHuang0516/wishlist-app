# #18 第 146 批：首頁節日卡日期邊界

在已安裝既有相依工具、Playwright 和 Chromium 的 `client/`：
```sh
QA_PORT=4446 node --test qa/home-holiday-calendar-mock.e2e.mjs
```
可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 及 `QA_EVIDENCE`。固定的是瀏覽器日期，沒有改 OS 時間或實際資料。

- 台北 390px：2026 年四個已配置的變動節日保留至當天深夜，2027 年端午採不同日期。
- 台北 980px：年末接下一年元旦；2028 年只顯示既有固定節日和資料未更新提示，不挪用已知年的清明或農曆日期。
- 洛杉磯 390px：用 en-US 驗感恩節是十一月第四個星期四，跨本地午夜後才改顯示下一個節日。
- 驗的是產品既有節日卡，不是法定放假、補班或補假。所有 GET 都是本機假資料，沒有外連或寫入。
