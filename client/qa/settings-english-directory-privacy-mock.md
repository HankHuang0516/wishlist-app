# 英文設定目錄與送禮聯絡資料

從 `client` 執行 `node --test qa/settings-english-directory-privacy-mock.e2e.mjs`。需現有 Vite、Playwright 和 Chromium；可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 與 `CHROMIUM_PATH`。

- 390px：核對設定目錄各功能的英文名稱與路徑，不開啟安全設定或購買。
- 980px：從送禮資料入口進入私人資料，鍵盤展開聯絡方式；用「手機隱藏、Email 公開」的合成值確認兩個可見性狀態獨立，原聯絡欄位仍不可直接編輯。
- 390px：無效子頁回退目錄，查看英文語言設定再返回，不修改偏好。

純本機假 GET，截圖遮蔽聯絡欄位，無帳號寫入、付款或外連。
