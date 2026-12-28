# 真的 App 在模擬手機上走一遍

用戶手機裡的 App 是從商店裝的，伺服器改了它不會跟著改。這裡用商店版那一版的程式（`app.json` 的 commit）做出 App，**程式一行不改，只換伺服器網址**，裝進 GitHub Actions 的模擬手機，照用戶的方式點，並用畫面上真的出現的字和照片判斷。`tools/regress` 測的是同一版 App 讀不讀得懂資料；這裡測畫面。

| | 接哪裡 | 身分 | 走哪些 |
| --- | --- | --- | --- |
| `isolated` | 執行環境裡的伺服器＋空資料庫＋合成資料 | 登入（臨時產生的假帳號） | 登入、第一件與第三件外部商品、會員刊登、收藏、聊天開圖、用相簿照片刊登、我的刊登、登出 |
| `public` | 正式站的舊網址（跟用戶手機裡的一樣） | 訪客，只讀 | 探索、第一件與第三件外部商品、搜尋再點一件、地圖、回到商品列表 |

出現「商品可能已變更」「無法開啟…」「請重新整理」這類訊息、標題或價格不對、照片沒有載入，都算沒過。整段會從頭再走一次，第二次還是沒過才算失敗。

## 什麼時候跑

`.github/workflows/app-e2e.yml`：每天一次、在 Actions 頁手動按、以及改到 `server/` 或 `mobile/` 的 PR（只跑 `isolated`）。手動跑可以填 `server_ref`，拿別的 commit 的伺服器來試：填 `f85af0f97920cbf9fbac3a5b7890c2afa11e0a3c`（#616 之前）會停在「登入後打開第一件外部商品」，畫面就是 2026-12-28 用戶看到的那一句。

結果在該次執行的頁面；`summary.json` 是固定格式（`project`、`test`、`passed`、`failed`、`steps`、`screenshots`），每一步的截圖在 `walk-…` 附件裡。沒過時另有當下畫面 `failed-screen.png`、手機紀錄和伺服器收到的請求。

## 檔案

- `flows/`：步驟（[Maestro](https://maestro.mobile.dev)，同一份格式 Android 和 iOS 都能用）。一個檔案是一步。
- `run.mjs`：準備資料、開始走、判斷照片、寫結果。`isolated.mjs`、`seed.cjs`：隔離的伺服器與合成資料。
- `outside.cjs`：伺服器要的商品圖和地址查詢由這裡回答，測試不連 Flickr 和 OpenStreetMap。
- `certificate.sh`、`start-emulator.sh`：App 只接受 https，所以每次做一張用完就丟的憑證，只有那支模擬手機信任它。

`mobile/scripts` 的既有工具要在這台 Mac 上、用另一個套件名稱的 QA 版 App 跑；那個版本走 http，而 2.0.27 不接受 http 的外部商品圖片，所以測不到登入後的外部商品。這裡沿用它們的合成照片與測試資料庫檢查。

## App 上架新版時

改 `app.json`。App 做好後會留在快取，同一版不會重做。
