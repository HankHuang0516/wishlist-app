# 第 193 批：行銷圖調整期限、暫停和原圖選用

從已安裝 Vite、Playwright、Chromium 的 `client/` 執行：
```sh
QA_PORT=4493 node --test qa/marketing-revision-window-mock.e2e.mjs
```
可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE` 指定。

- 390px：距合成交付還有四天的免費調整期限，服務暫停時仍顯示期限，但不能選圖或改調整文字。
- 980px：服務已開放時只在瀏覽器勾第三張、填調整草稿；原確認文案仍唯讀。
- 980px：已調整的工作可換回同一格的原圖，不插入重複格位，也不再提供第二次免費調整。

固定測試時間；帳號、工作、圖片都為合成。只有本機假 GET。未生成、未套用、未保存、未刊登或連外。
