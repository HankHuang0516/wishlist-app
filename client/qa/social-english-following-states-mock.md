# 第 201 批：英文追蹤清單讀取與取消預覽

在裝好 Vite、Playwright 和 Chromium 的 `client/`：
```sh
QA_PORT=4501 node --test qa/social-english-following-states-mock.e2e.mjs
```
可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 390px：兩個合成關係，核對公開資料和願望路徑；退追蹤預覽只點名選定的對象，按取消後保留清單與焦點。
- 980px：HTTP 200 但內容不合格式不是空清單；手動重讀收到有效空陣列才顯示空。
- 390px：已讀到 1 人但上限仍未知，僅重查上限不清除清單。

只用本機合成 GET，取消預覽不觸發追蹤或退追蹤。不聯絡、不寫入、不碰正式資料。
