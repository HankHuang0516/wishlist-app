# 本機 mock E2E：來源線索地圖（#18）
在 `client/` 裝好相依套件與 Playwright／Chromium：
`node --test qa/source-map-read-mock.e2e.mjs`。
可指定 `QA_PORT`（預設 4218）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

匿名 390／980px：用合成兩筆概略地區線索核對清單、地圖鍵盤選取、選單與網址 ID；以假 503 驗「未知」和手動重讀；只有假 200 空回應才顯示零件。六個地圖圖磚在瀏覽器攔截後直接回傳本機生成的空白圖，不下載真圖。其餘外連、寫入、憑證都封鎖。不點原始來源或聯絡賣家、不驗證位置／商品庫存。
