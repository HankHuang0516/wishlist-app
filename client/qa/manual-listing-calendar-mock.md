# 手動商品表單：選填期限日曆（#18 第 111 批）

在 `client` 準備依賴和 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4411 node --test qa/manual-listing-calendar-mock.e2e.mjs
```

可設定 `QA_EVIDENCE`、`CHROMIUM_PATH`。只用 127.0.0.1 合成 GET；不儲存、不發布、不選照片。

- 固定本機時間於台灣 2028/2/29 凌晨，確認畫面仍定位台灣閏日；方向鍵可以跨月，Enter 才套用。
- Tab 及 Shift+Tab 會在日曆內循環，點背景關閉不套用日期。**另記發現（不算 PASS）**：980px Chromium，點背景後焦點落回 BODY，不回開啟按鈕；直接選日和清除日期會回原按鈕。
- 手填日期、換月、回到原月及清除日期皆未送出。
