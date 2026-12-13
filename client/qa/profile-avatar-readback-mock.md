# 本機 E2E：大頭照待確認與只讀查核（#18）
在 `client/` 裝好相依套件、Playwright／Chromium，執行 `node --test qa/profile-avatar-readback-mock.e2e.mjs`。可設 `QA_PORT`（4427）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
用隔離瀏覽器建立一個假的本機待確認提醒，驗重載不重送、503 後仍未知、讀回目前照片不等於原回執、保留提醒與只清掉合成提醒。沒有選檔、上傳、正式資料、實際後台寫入或外連。
