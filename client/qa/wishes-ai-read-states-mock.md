# 我的願望：排序、AI 狀態與參考價格（#18 第 94 批）

在 `client` 安裝依賴和 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4394 node --test qa/wishes-ai-read-states-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 和 `QA_EVIDENCE` 指定瀏覽器及證據目錄。只用 127.0.0.1 和合成 GET，不開外部連結、不變更願望。

- 三種清單排序實際檢查卡片順序；搜尋不分大小寫，清除時保留排序。
- 假資料分別呈現 AI 排隊、辨識中與失敗，不顯示不存在的價格。
- 幣別未知和最高預算 0 適當呈現；只讀連結屬性與願望狀態，不點隱藏、完成或外部連結。
