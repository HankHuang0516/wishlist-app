# #18 第 149 批：面交預約資訊與可用操作

在 `client/` 安裝既有相依與 Playwright Chromium 後：
```sh
QA_PORT=4449 node --test qa/chat-meetup-visibility-mock.e2e.mjs
```
可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定版本，`QA_EVIDENCE` 指定輸出。

- 390px：提議保留版本與各方同意狀態；合成私密座標／多行備註預設在折疊區內，鍵盤可展開，再收回。
- 980px：商品已停止刊登時，不能按同意或改期，但取消既有預約仍是可用入口。
- 390px：固定瀏覽器時間為面交開始後；賣家已回報、買家未回報時不宣稱雙方完成，買家自己的回報入口仍可用。
- 所有資料都是合成，只有本機假 GET。不執行同意、回報、取消或其他寫入，不開真實地點或外連。
