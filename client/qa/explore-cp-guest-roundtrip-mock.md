# 探索比價：訪客入口、排序與返回
在 `client/` 安裝相依套件、Playwright、Chromium 後執行：
```sh
QA_PORT=4555 QA_EVIDENCE=.qa-artifacts/explore-cp-guest-roundtrip \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/explore-cp-guest-roundtrip-mock.e2e.mjs
```
可用 `CHROMIUM_PATH`。使用本機合成 GET，不執行比價核對、不接觸帳密、不連外。

- 390×500：訪客看到尚待核對時可捲到登入入口，滑鼠放開才進登入；回到探索仍保留原搜尋。
- 980×500：等待比價資料時不先顯示訪客核對入口，讀完才出現。上方排序和篩選視窗皆有相同的三個原價排序選項。
- 390×500：長按「高CP激推」放開才切換，單點之後只須返回一次。另記雙擊是否多留一筆，不計 PASS。
