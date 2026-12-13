# 隱私頁：捲動、返回及雙擊的歷史紀錄
在 `client/` 裝好相依套件及 Playwright Chromium：
```sh
QA_PORT=4547 QA_EVIDENCE=.qa-artifacts/privacy-link-activation \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/privacy-link-activation-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。只讀本機頁面，不連外、不啟動支援聯絡或提出刪除。

- 繁中 390px、英文 980px：從文末開支援或刪除帳號說明，立即按上一頁會回到原政策網址，包含原查詢參數；前進可回到正確說明。
- 直接開政策頁時，頁內返回鍵替換目前這筆歷史並回首頁。
- 雙擊為獨立觀察：記錄實際增加幾筆，以及按一次上一頁的目的地。增加兩筆且第一次返回仍在目的頁，列為發現，不計 PASS，不改 App。
