# Dispatch #18: public wishlist and wish details (read only)

From client with Vite and Playwright/Chromium installed:
`node --test qa/public-wishlist-detail-mock.e2e.mjs`.
Optional: QA_PORT, QA_EVIDENCE, PLAYWRIGHT_MODULE and CHROMIUM_PATH.

Uses the actual page in local Vite on loopback, fresh guest Chromium sessions and mocked GETs. At 390px checks guest registration, an item detail modal, reference price versus budget, and 404 versus a successful empty list. External links are inspected, never opened. No sharing, claims, private reads, or any writes.

## 發現的問題（產品未修改）

完整執行目前預期 **2 通過、2 失敗，結束碼 1**。兩條失敗是實際產品行為，不列入 PASS；測試保留正向斷言。只跑原本的兩條 smoke：
`node --test --test-name-pattern='public-detail-(guest-opens-readonly-wish|404-then-empty)' qa/public-wishlist-detail-mock.e2e.mjs`。

- **公開清單加入入口被遮住**：390×820，檢查「立即加入」中心點。預期 `elementFromPoint` 命中按鈕（或其子元素），實際命中下方導覽列的「我的」；`WishlistDetail.tsx:601–609`（z-40）對 `BottomNav.tsx:18`（z-50）。沒有點擊、送出註冊或寫入。
- **404 顯示未翻譯鍵且兩連結貼在一起**：`WishlistDetail.tsx:317` 在畫面顯示「返回我的清單auth.login」；兩連結間距 0px。測試拒絕畫面出現未翻譯鍵，保留重現截圖與幾何數值。

兩張截圖與結果見 qa-playbook 覆蓋報告 `step2/dispatch18/batch41/review-findings/`。
