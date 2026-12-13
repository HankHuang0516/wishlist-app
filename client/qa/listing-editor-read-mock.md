# 我的商品：唯讀開啟編輯表單（#18 第 90 批）

在 `client` 安裝依賴及 Playwright Chromium 後，執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4390 node --test qa/listing-editor-read-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 指定瀏覽器，`QA_EVIDENCE` 指定證據資料夾。瀏覽器只讀本機 Vite 和合成 GET；地圖保留真實元件，但樣式替換為無圖磚的本機空樣式，不請求定位。

- 原有名稱、說明及價格正確帶入；確認欄名與長度限制。
- 缺售價和免費贈物的 0 不混淆；未修改直接關閉、重開不會出現已恢復草稿提示。
- 移除警告只讀，未按儲存、捨棄、移除及其他變更按鈕。
