# 手動商品表單：本機預覽（#18 第 103 批）

在 `client` 準備依賴與 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4403 node --test qa/manual-listing-preview-mock.e2e.mjs
```

可設定 `QA_EVIDENCE`、`CHROMIUM_PATH`。使用隔離的本機合成身分，只有 127.0.0.1 假 GET；不選照片、不開地圖、不登入、不按儲存或發布。

- 未填商品、售價與地點有明確提示；預設不在地圖顯示。
- 選贈物時固定免費、關掉可議價；改回全新，售價留白，名稱和交付選擇仍保留。
- 私人照片清單 503 顯示可重讀；重讀成功清除提示，不清除未提交的名稱。
