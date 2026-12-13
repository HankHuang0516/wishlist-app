# 賣場的登入、解除封鎖預覽與讀取界線（派工 #18）

由 `client` 執行 `node --test qa/storefront-access-read-mock.e2e.mjs`。需已有 Vite 相依套件、Playwright 和 Chromium；可選 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_PORT` 和 `QA_EVIDENCE`。預設將證據寫入 `.qa-artifacts/storefront-access-read/`。

- 390px 英文訪客：只提示登入，保留返回賣場路徑。超過可用 ID 範圍時顯示無效連結。兩者不發 API 請求。
- 390px 繁中：測試資料已由本人封鎖。開啟解除封鎖預覽後以 Escape 取消，回到原按鈕且不提交。
- 980px 英文：假 HTTP 200 缺商品陣列時顯示讀取失敗，不當作空賣場。讀取中不能再發請求；有效回覆後恢復商品和圖片。
- 觀察：HTTP 200 商品的照片陣列是空的時，解析器拒絕整份回覆，並不會走到卡片的「照片未提供」分支。這不是照片缺漏備援驗收，不計該列 PASS。

僅合成資料、127.0.0.1 Vite 與假 GET；不進行封鎖、解除封鎖、追蹤或任何寫入，不連正式站。
