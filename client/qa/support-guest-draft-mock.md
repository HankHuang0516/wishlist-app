# 英文支援頁：訪客入口、分流與未送草稿

從 `client` 執行 `node --test qa/support-guest-draft-mock.e2e.mjs`。需已安裝 Vite 相依套件、Playwright 和 Chromium；可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 與 `CHROMIUM_PATH`。

- 390px：支援說明不要求先登入，也明示不要提供密碼或完整付款資料。檢查入口尺寸和中央點可觸及。
- 980px：商家合作、重設密碼、刪除帳號資料、隱私政策各有自己的站內目的地。鍵盤開啟重設頁，保持空白，沒有發信。
- 390px：測試同頁關閉再開啟保留未送出的合成回饋，沒有收件編號。不表示重新整理或跨頁會保留。

禁止所有非 GET、API 和外域請求。截圖遮蔽 Email。
