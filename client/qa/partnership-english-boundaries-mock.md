# #18 第 145 批：英文供給合作頁範圍與授權
在 `client/` 安裝既有相依與 Playwright Chromium 後：
```sh
QA_PORT=4445 node --test qa/partnership-english-boundaries-mock.e2e.mjs
```
可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定本機版本；`QA_EVIDENCE` 指定截圖與 JSON 輸出。

- 390px：英文頁清楚區分合作邀請、授權、商品匯入與外站賣家身分；寫明不保證成效、撤回優先。
- 980px：合作流程區分權利、少量樣本和私人預檢，明列圖片權利、來源和售出後更新方式。競標不當作固定售價。
- 390px：站內合作意向英文頁不把寄表單當授權；不填或寄出，瀏覽器返回保留原查詢字串。
- 不讀任何 API，不開外站、名片或郵件，不送表單。
