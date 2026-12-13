# 派工 #18 第 236 批：公開刊登相簿、分享取消及重讀

- 390px：實際瀏覽器快速雙擊上一張／下一張，兩張相片停在各自邊界，不超出範圍。
- 980px：模擬取消分享選單，不複製、不傳送；分享文字展開後不可編輯，可再收合。
- 390px：同一事件回合啟用兩次重讀，只送一次新 GET；等待期間移除舊照片與舊分享文字，新版回應後回到第一張、顯示新的版本連結與交付選項。

從 `client/` 執行：

```sh
QA_PORT=4536 QA_EVIDENCE=/tmp/dispatch18-b236 \
node --test qa/public-listing-gallery-and-recovery-mock.e2e.mjs
```

可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。只有本機合成刊登、假照片、假 GET 和假分享選單，不接觸正式站、不改產品。截圖前移除 Email。
