# 第 192 批：來源管理表單、公開快照與原保存結果

從已安裝 Vite、Playwright、Chromium 的 `client/` 執行：
```sh
QA_PORT=4492 node --test qa/source-manager-location-isolation-mock.e2e.mjs
```
可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE` 指定瀏覽器與輸出。

- 980px：私人草稿換選宜蘭／澎湖後，公開快照仍保留原行政區。
- 980px：已記錄的桃園地區不被未存的基隆選項覆蓋，重載回到原資料。
- 390px：原保存回執仍未確認時，重查假 503 不解除縣市、行政區或保存控制的鎖定。

只驗本機假 GET 與未送出的瀏覽器表單，不驗正式狀態、地理資料、刊登或登入。
