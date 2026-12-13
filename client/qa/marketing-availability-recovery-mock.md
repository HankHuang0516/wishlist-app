# 第 194 批：行銷助手查核、逾時與英文歷史

從已安裝 Vite、Playwright 與 Chromium 的 `client/` 執行：
```sh
QA_PORT=4494 node --test qa/marketing-availability-recovery-mock.e2e.mjs
```
可設定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 390px：生成服務回假 503 時不開放；手動重查得到已開放的假回覆後才解除停用，不建立工作。
- 390px：工作逾時而生成暫停時，區分沒有交付、沒扣次數，並停用再次排隊；這是 UI 文字，不是帳本驗收。
- 980px：英文已確認歷史分開顯示原圖、選中狀態與新圖，唯讀且不提供再次調整。

合成帳號、圖片和工作；只有本機假 GET，無外連、寫入、生成、套用或上架。
