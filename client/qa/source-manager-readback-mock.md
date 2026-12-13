# 來源商品管理：唯讀分頁、資料讀回與查核
在 `client/`（已安裝原有相依套件）執行：
```sh
QA_PORT=4464 QA_EVIDENCE=.qa-artifacts/source-manager-readback \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/source-manager-readback-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定既有 Chromium。不需要管理登入或金鑰；假回應只在 loopback，拒絕非 GET、其他 API、認證標頭及外部連線。
- 390px：公開快照、私人修改、私人待審和已撤回分開標示；分頁 503 保留舊資料，重讀後重複 ID 不覆蓋首筆。
- 980px：取消重新讀回會保留本機未存的名稱；同意後只重讀相同資料 ID，名稱和版號更新。
- 980px：區分資料結構缺口和受信實證缺口；快照有效狀態獨立顯示，歷史讀取不變更表單。
本測試只驗網頁的回覆呈現，不驗正式登入、權限、保存或發布。

列表的快照有效期提示只驗公開狀態及有效期限，不把簡體字當預期文案。文案混用的截圖與發現另見 `source-manager-draft-preview-mock.md`。
