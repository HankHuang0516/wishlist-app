# 英文交易與送禮認領：狀態、幣別和空值
從 `client/` 已安裝相依套件後執行：
```sh
QA_PORT=4473 QA_EVIDENCE=.qa-artifacts/purchase-history-labels \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/purchase-history-labels-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。只用本機假 GET 和合成交易；不付款、不訂閱、不變更認領或連外。
- 390px：每筆交易保留原幣別與數字，未知類型／狀態用保留原值的通用標籤，不當成完成。
- 980px：桌機欄位與原日期對應；已退款的金額不轉成其他幣別，另一側顯示不可閱覽的認領。
- 390px：沒有參考價不同於 TWD 0；空名稱有代稱，不生出本來不存在的商品連結或照片。
