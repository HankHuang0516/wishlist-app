# 設定的 AI 整合：本機提醒與唯讀缺少狀態
從 `client/` 執行，需要既有相依套件與 Playwright：
```sh
QA_PORT=4472 QA_EVIDENCE=.qa-artifacts/settings-ai-reminder \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/settings-ai-reminder-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。所有提醒都是隔離瀏覽器內的合成資料。指令端點唯一允許的回覆是本機假 GET `{available:false}`；沒有真金鑰、建立、輪替、剪貼簿寫入或連外。
- 手機：打開進階才呈現解說、文件入口與未操作的按鈕；關上後卸載面板。
- 桌機：原提醒不會重開自動查詢或重送；明確唯讀查核收到缺少回覆後，仍保留原提醒及清理保護。
- 手機：無效提醒不顯示複製或取得指令的操作；重讀後若仍無效就維持阻擋。
