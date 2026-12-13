# 進版日誌：版本、日期與說明不串列

從 `client` 執行 `node --test qa/changelog-release-boundaries-mock.e2e.mjs`，需本機 Vite 相依套件、Playwright 與 Chromium。可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 與 `CHROMIUM_PATH`。

- 390px：地圖公開位置限制與贈物網頁／App 更新時程留在各自的版本，文字不被卡片裁切。
- 980px：同一天的返回功能與代問時間排序，在不同版本，說明不互相混入。
- 390px：較舊的探索地圖同意、來源分頁與失敗／未完成結果說明可以讀到。

只驗本機進版日誌呈現。不是對日誌所述功能或正式部署的驗收；不呼叫 API、不連外、不寫入。
