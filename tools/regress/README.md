# 回歸測試：商店版 App 和網頁還能不能用

用戶手機裡的 App 是從商店裝的，伺服器改了它不會跟著改。App 很嚴格：回應裡多一個它不認得的欄位，或圖片網址不是它自己的網址，整個畫面就打不開。這裡用商店版 App 自己的程式去讀伺服器的回應。

| 指令 | 測什麼 | 什麼時候跑 |
| --- | --- | --- |
| `node tools/regress/run.mjs signed-in` | 隔離的伺服器＋測試資料庫＋假帳號：登入、上傳照片、刊登、我的刊登、賣家頁、探索、外部商品、聊天文字和照片、願望與配對 | 每個 PR（CI） |
| `node tools/regress/run.mjs public` | 正式站的公開回應（舊網址 2027-01-01 停用，只讀 `wishlist.eclawbot.com`） | 每天 |
| `node tools/regress/run.mjs web` | 真的瀏覽器走一遍：首頁、探索、搜尋、點商品、圖片、返回 | 每天 |
| `node tools/regress/run.mjs daily` | `public` 加 `web` | 每天，以及部署或搬家之後 |

## 每天跑一次

```sh
npm ci --prefix server          # 第一次或 server/package-lock.json 有變才需要；會一起下載瀏覽器
node tools/regress/run.mjs daily
```

**在 muse 雲端**，安裝時的下載會被擋，改成分兩步，瀏覽器只裝測試要用的那一種：

```sh
npm ci --prefix server --ignore-scripts
(cd server && npx puppeteer browsers install chrome-headless-shell)
node tools/regress/run.mjs daily
```

雲端出網用的設定（`HTTPS_PROXY`、`NO_PROXY`、`NODE_EXTRA_CA_CERTS`、`PUPPETEER_CACHE_DIR` 等）照原樣留在環境裡就好，會自動帶給 `public`、`web` 和瀏覽器；`signed-in` 不會拿到。

- 需要 Node 24。不用帳號、金鑰或資料庫，只讀公開網址，約 3 分鐘。
- 結束代碼：0 全過；1 Wishlist 有東西壞了；**3 環境跑不起來，沒測到的部分等於沒有測**，不算過，也不是產品壞了。
- 開跑前會先試能不能連網、瀏覽器開不開得起來。不行時 JSON 的 `environment` 是 `false`，`untested` 寫哪一段和原因。
- 最後一行固定是一筆 JSON：`environment`、`untested`、`project`、`test`、`passed`、`failed`、`steps`（哪一段、哪一步、原因）、`screenshots`（截圖檔）。
- 一段沒過會自動整段再跑一次，第二次還是沒過才算失敗。
- 截圖放在目前資料夾的 `regress-screenshots`，用 `REGRESS_SCREENSHOTS` 可以換位置。
- 每次讀取間隔 3 秒，請不要同時跑兩份，會用掉同一個網路的讀取額度。

## 看 App 每日走一遍的結果

```sh
node tools/regress/e2e-status.mjs
```

讀**今天**（台灣時間）那次 App 走一遍的結果（`mobile/app-e2e` 那一套），不用金鑰，只讀。在這個專案的資料夾裡跑，輸出一行 JSON：

| 結束代碼 | `ok` | 意思 | 看哪裡 |
| --- | --- | --- | --- |
| 0 | `true` | 都走過，全過 | |
| 1 | `false` | 有一步沒過、到中午 12:00 還沒有今天的結果，或排程被停用 | `steps`：哪一步、原因 |
| 3 | `false` | 沒有發現壞掉，但有一段沒測到（通常是 GitHub 沒有排到 Mac） | `untested` |
| 4 | `null` | **今天的結果還沒出來**，不算過也不算沒過，12:00 前再讀一次 | `pending`：還在跑或還沒開始；`last`：前一次的結果 |

其他欄位：`at`（台灣時間）、`run`（執行頁）、`screenshots`（截圖附件連結，下載要登入 GitHub）。

每次走完，工作流程最後一段會把結果寫到 `app-e2e-result` 分支的 `daily.json`，這個指令先讀那個檔（讀不到就改用 git 抓那個分支），不佔 GitHub API 的次數。檔案裡沒有今天的結果，才問 API 是還在跑還是沒開始；沒登入的人每個網路位址每小時只能問 60 次，被拒絕時原因會寫剩幾次、幾點重置。

## 在自己的電腦跑 signed-in

需要一個空的本機 Postgres 資料庫，名稱以 `wishlist_marketplace_test_` 開頭。`TEST_DATABASE_URL` 和 `DATABASE_URL` 都指到它，然後：

```sh
cd server && npm ci && npm run build && npx prisma migrate deploy && cd ..
node tools/regress/run.mjs signed-in
```

## App 上架新版時

在 `versions.json` **加一行**新版本和它的 commit（完整 40 碼）。**舊版那行要留著**，還有人在用。`public` 會查 App Store 目前的版本，不在名單上就算沒過。Google Play 沒有公開的查詢方式，要自己記得加。

## 沒測到的

- App 的畫面操作（按鈕、版面、手勢、推播、付款）：這裡只測資料讀不讀得懂。
- 被標成疑似詐騙的外部商品：2.0.27 不認得 `scamCaseUrl`，這種商品在它上面仍然打不開。
