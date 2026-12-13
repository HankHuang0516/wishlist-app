# 英文通知設定：App、瀏覽器與 Email
在 `client/` 裝好原依賴及 Playwright／Chromium 後：
```sh
QA_PORT=4475 QA_EVIDENCE=.qa-artifacts/notification-localized-boundaries \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/notification-localized-boundaries-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。測試唯讀本機合成帳號，攔截任何非 GET、外連或推播權限要求；不切換任何偏好或寄信。
- 390px 訪客不讀後台偏好，登入連結保留通知設定返回路徑。
- 980px 已確認的行銷偏好為開，但不等於已開通郵件或瀏覽器推播；必要帳號郵件、App 通知和預覽風險各自提示。
- 390px App 偏好讀取延遲，畫面不把未知當作全關；回覆後才顯示四項確定的值，不改動已確認的 Email 偏好。
