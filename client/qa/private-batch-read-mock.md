# 私人批次草稿：唯讀初始狀態（#18 第 104 批）

在 `client` 準備依賴及 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4404 node --test qa/private-batch-read-mock.e2e.mjs
```

可設定 `QA_EVIDENCE` 和 `CHROMIUM_PATH`。只用 127.0.0.1 的假 GET 及拋棄式合成身分，不登入、不選檔、不開鏡頭、不儲存、不刊登。

- 合成帳號未開放 AI 時正確提示，空清單只在讀回成功後顯示；手動路徑仍存在。
- 假 503 時不誤顯示空清單，拍照和選檔都停用；重新載入成功才恢復。
- 訪客只見登入入口，沒有讀私人草稿，也沒有擷取或刊登按鈕。
