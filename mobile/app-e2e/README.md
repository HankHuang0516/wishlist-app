# 真的 App 在模擬手機上走一遍

用戶手機裡的 App 是從商店裝的，伺服器改了它不會跟著改。這裡用商店版那一版的程式（`app.json` 的 commit）做出 App，**程式一行不改，只換伺服器網址**，裝進 GitHub Actions 的模擬手機，照用戶的方式點，並用畫面上真的出現的字和照片判斷。`tools/regress` 測的是同一版 App 讀不讀得懂資料；這裡測畫面。

| | 接哪裡 | 身分 | 走哪些 |
| --- | --- | --- | --- |
| `isolated` | 執行環境裡的伺服器＋空資料庫＋合成資料 | 登入（臨時產生的假帳號） | 登入、第一件與第三件外部商品、會員刊登、收藏、聊天開圖、用相簿照片刊登、我的刊登、登出 |
| `public` | 正式站 `wishlist.eclawbot.com`（舊網址 2027-01-01 停用，2.0.27 以前的 App 要更新才連得上） | 訪客，只讀 | 探索、第一件與第三件外部商品、搜尋再點一件、地圖、回到商品列表、會員刊登 |

出現「商品可能已變更」「無法開啟…」「請重新整理」這類訊息、標題或價格不對、照片沒有載入，都算沒過。整段會從頭再走一次，第二次還是沒過才算失敗。

正式站當下沒有附照片的會員刊登時，那一步寫「沒有可測的」，放在 `skipped`，不算過也不算壞。

## 對正式站的流量

`counted.mjs` 讓模擬手機的請求先經過執行環境再到正式站，內容不改。它數每一次請求（圖片也算），**任何 60 秒內最多放行 20 次**，多的排隊，App 等著要的資料排在圖片前面。每開一頁前至少停 30 秒，並等上一頁的請求大致清空。實際數字寫在 `summary.json` 的 `requests` 與 `busiestMinute`，明細在 `requests.log`。因為經過這一段，正式站的憑證是由執行環境檢查，不是由手機檢查。Android 與 iPhone 各自計數。

## 什麼時候跑

`.github/workflows/app-e2e.yml`：每天一次（排在 00:23，GitHub 可能晚好幾個小時才開始）、在 Actions 頁手動按、以及改到 `server/` 或 `mobile/` 的 PR（只跑 Android 的 `isolated`）。iPhone 只在每天和手動時跑，不擋 PR：GitHub 的 Mac 比較慢（走完約 40 分鐘，第一次要先做 App 會更久），有時排不到。它等 Android 走完才開始，兩支手機不會同時打正式站。手動跑可以填 `server_ref`，拿別的 commit 的伺服器來試：填 `f85af0f97920cbf9fbac3a5b7890c2afa11e0a3c`（#616 之前）會停在「登入後打開第一件外部商品」，畫面就是 2026-12-28 用戶看到的那一句。在 main 上走完後，最後一段 `Result` 把結果寫到 `app-e2e-result` 分支，用 `tools/regress/e2e-status.mjs` 讀。

結果在該次執行的頁面；`summary.json` 是固定格式（`project`、`test`、`passed`、`failed`、`steps`、`screenshots`），每一步的截圖在 `walk-…` 附件裡。沒過時另有當下畫面 `failed-screen.png`、手機紀錄和伺服器收到的請求。

## 檔案

- `flows/`：步驟（[Maestro](https://maestro.mobile.dev)，同一份格式 Android 和 iOS 都能用）。一個檔案是一步。
- `run.mjs`：準備資料、開始走、判斷照片、寫結果。`isolated.mjs`、`seed.cjs`：隔離的伺服器與合成資料。
- `outside.cjs`：伺服器要的商品圖和地址查詢由這裡回答，測試不連 Flickr 和 OpenStreetMap。
- `phone.mjs`：Android 和 iPhone 不一樣的地方（安裝、加相片、代理、截圖）都在這裡。
- `build-android.sh`、`build-ios.sh`：做出 App；iPhone 版是模擬器用的，不需要 Apple 的簽章。
- `certificate.sh`、`start-emulator.sh`、`start-simulator.sh`：App 只接受 https，所以每次做一張用完就丟的憑證，只有那支模擬手機信任它。

`mobile/scripts` 的既有工具要在這台 Mac 上、用另一個套件名稱的 QA 版 App 跑；那個版本走 http，而 2.0.27 不接受 http 的外部商品圖片，所以測不到登入後的外部商品。這裡沿用它們的合成照片與測試資料庫檢查。

## App 上架新版時

改 `app.json`。App 做好後會留在快取，同一版不會重做。

## 出新版時：從商店版更新

`.github/workflows/app-update.yml`：改到版本號（`app.config.js`）、網址（`service.json`）或這個資料夾的 PR 會跑，Android 和 iPhone 都跑，也可以手動按。`run.mjs upgrade <商店版> <新版>` 先裝商店版，登入、收藏、留一則沒送成的訊息，再像商店那樣直接蓋上新版，確認不用重新登入、訊息還在而且送得出去、收藏和未公開的草稿都在，接著刊登一件、登出。

兩版連的網址可以不一樣：模擬手機的請求經過 `run.mjs`，新舊網址都送到同一台隔離伺服器；舊網址拿到的回應會寫舊網址，跟正式站留著的轉接一樣。推播由旁邊的電腦直接交給模擬手機，測到顯示和點開聊天；從 Expo、Google、Apple 送到手機的那一段沒有測。最後以訪客打開外部商品，照片故意載不到，確認會說明，按「重新載入照片」就好。

## 同畫面截圖：main 對新版

`.github/workflows/app-update.yml` 的 `Android shots (main vs next)`：同一份合成資料、同一帳號，先裝 main 的 App 拍探索、首頁、我的商品、賣場的平常與斷線（360 寬，探索加一張平板），再蓋上新版拍同一組（`run.mjs shots <main> <新版>`，步驟在 `flows/shots/`）。斷線是隔離伺服器什麼都不回（`/cut`），像手機失去網路。平常那張可以跟 main 逐點比，確認版面沒被推動。截圖在 `shots-android` 附件。

## 網址

App 連哪裡只寫在 `mobile/service.json`，而且只能是自己的網域，以後換主機改 DNS 就好，不用再上架。`tools/own-domain/check.mjs` 會擋下還有 `up.railway.app` 的 App 檔；`src/serviceAddress.ts` 裡那一個是舊資料的標籤，不會拿來連線。

## 走過時發現、2.0.28 已修好和下一版要修的

`app.json` 換成 2.0.28 時，把 `flows/isolated/09-my-listings.yaml` 改成兩個平台都先按「稍後」。

- [x] Android 手動刊登發布後，「已確認商品刊登」被「我的商品」蓋住。
- [x] 訪客打開外部商品，照片載入失敗時只留一塊空白。現在會自動再試兩次，還是不行就說明並可以按「重新載入照片」。
- [ ] Android 的商品詳情、我的商品、刊登：狀態列是白字配淺底，看不到時間。
- [ ] 登入偶爾顯示「暫時無法確認結果」，伺服器其實已經回成功（12/29 在 iPhone 模擬手機的商店版 2.0.27 遇到一次，整輪重走就正常，原因還沒查到）：查 App 等多久才放棄，以及能不能自己確認結果。
