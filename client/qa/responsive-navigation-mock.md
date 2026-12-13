# 響應式導覽與未讀徽章（#18 第 105 批）

在 `client` 準備依賴與 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4405 node --test qa/responsive-navigation-mock.e2e.mjs
```

可設定 `QA_EVIDENCE`、`CHROMIUM_PATH`。全部使用 127.0.0.1 和合成身分，無真正登入、聊天或寫入。

- 980px：桌面主導覽有六個可辨識的入口；鍵盤 Tab 後 Enter 進設定，返回條款頁取消目前頁標記。
- 390／639／640px：窄版只顯示底部四個入口，640px 切到桌面主導覽；目前頁標記一致。
- 英文窄版：假未讀 105 顯示 99+，徽章標籤保留實際 105；重讀確認零才移除。沒有改動聊天狀態。
