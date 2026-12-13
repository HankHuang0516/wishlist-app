# 第 190 批：同日更新與歷史規則

從已備妥 Vite、Playwright 和 Chromium 的 `client/` 執行：
```sh
QA_PORT=4490 node --test qa/changelog-historical-notes-mock.e2e.mjs
```
可設定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 390px：AI 滿載與排隊說明各留在自己的版本。
- 980px：同日的新、舊贈物代問說明分開，較新版本在前，不把舊額度寫成新規則。
- 390px：登入過期的公開分享說明及私人願望資料不隨連結分享的說明，各留在自己的版本。

檢查各說明行沒有超出卡片。這些只驗本機進版日誌的文字與版本對應，不驗日誌所述功能、額度、上架或正式環境。沒有 API、外連或寫入。
