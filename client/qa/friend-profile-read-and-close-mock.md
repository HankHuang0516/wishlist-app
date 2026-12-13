# 派工 #18 第 244 批：好友資料載入與取消追蹤警告

在 390px 與 980px 用本機假資料核對：非法路由和訪客入口不同，從登入頁可返回原路徑；等好友資料和追蹤狀態兩筆假回應完成才顯示資料，空值與未公開分開。假 503 後同回合重讀連啟用兩次只跑一輪。取消追蹤連啟用兩次只開一個警告，取消後維持既有狀態，不提交追蹤變更。

在 `client/` 執行：

```sh
QA_PORT=4544 QA_EVIDENCE=/tmp/dispatch18-b244 \
node --test qa/friend-profile-read-and-close-mock.e2e.mjs
```

可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。只用合成會話與本機假 GET；不登入、不連外、不寫入、不改產品。截圖前清除 Email。
