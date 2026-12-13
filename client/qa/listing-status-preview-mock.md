# 我的商品：狀態預覽（#18 第 88 批）

在 `client` 安裝依賴及 Playwright Chromium 後，執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4388 node --test qa/listing-status-preview-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 指定瀏覽器、`QA_EVIDENCE` 指定報告資料夾。只走 127.0.0.1 Vite 與合成唯讀 API，不按最後確認，不變更任何商品。

- 在售：預覽標記保留與標記售出；Escape 或取消保持原狀。
- 已保留：預覽恢復在售；取消後仍在已保留分類。
- 移除：在 980px 顯示不可從本頁恢復的警告；取消後不移除。另在 390px 紀錄底部導覽是否遮住移除按鈕中心，不列入 PASS 矩陣。

## Escape 焦點複核

「標記保留」點開後按 Escape：Mac Chromium 148.0.7778.96 回到 `BODY`，雲端 Chromium 158.0.8127.0 回到原按鈕。兩邊的預覽都關閉，選單仍開。實際焦點及事件列入 `result.json` 的 `focusObservation`，不算 PASS，也不由測試補焦點。兩個瀏覽器都保留關閉預覽、狀態不變及沒有送出請求的功能檢查。
