# 探索贈物區：通知入口及本機草稿（#18 第 107 批）

在 `client` 準備依賴與 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4407 node --test qa/explore-gift-follow-mock.e2e.mjs
```

可設定 `QA_EVIDENCE` 與 `CHROMIUM_PATH`。只允許 127.0.0.1 的假 GET，使用拋棄式合成身分；不按儲存／停止，不寄信、不推播、不代問、不刊登。

- 已關注：設定延遲回應也不會短暫出現引導，安全提醒仍在頁尾。
- 未關注：進對話框預選所逛類型；本機 Email、代問開關可試切，取消類型後停用。關閉只重讀設定。
- 第一次讀取假 503：仍可開對話框；後續確認的已存類型優先於頁面分類，無變動不能儲存。
