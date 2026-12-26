# MiniMax Code 本機圖片辨識橋接器（測試版）

原本的 `server.mjs` 是隔離概念驗證；新增的 `poller.mjs` 可用於單一測試帳號，從 Railway 領取 APP 照片並回寫辨識結果。兩者都使用 Mac 上已登入的 `mcode-tools` host-managed Connector，不需將 MiniMax 登入憑證或 API key 放進 Railway。本機服務只監聽 `127.0.0.1`，poller 不開對外 webhook。請勿用個人 Token Plan 在此基礎上直接服務公開使用者。

## 執行

先確認 `mcode-tools auth status` 顯示 authenticated。用至少 24 字元的本機測試 token 設定 `WISHLIST_MINIMAX_BRIDGE_TOKEN`，再執行 `node tools/minimax-vision-bridge/server.mjs`。預設端口為 3777，可用 `WISHLIST_MINIMAX_BRIDGE_PORT` 調整。**不要**將 token 寫入 Git、外洩給前端，或設定路由器／Tunnel 公開此端口。

以 `Authorization: Bearer <本機測試 token>` 呼叫 `POST /jobs`，JSON 為 `{ "jobId": "test-1", "imageUrl": "https://wishlist-app-production.up.railway.app/api/listing-media/<UUID>/image" }`；服務回傳 202，再查 `GET /jobs/test-1`。圖片網址僅接受已核准的 Wishlist 圖片路徑，下載禁止轉址、限制 8 MiB，驗證 JPEG／PNG／WebP 檔頭。任務一次只跑一張，最多排隊 5 張，同 ID 重送不會重複執行。輸出只包含可見主體、文字、招牌明示價格與證據；**明示價格不是二手市場估價**。

處理過程：下載圖片至權限受限的系統暫存目錄 → `mcode-tools upload-temp-url` → `connector__matrix__describe_images` → 解析及驗證 JSON → 刪除本機暫存圖片。MiniMax 上傳的暫存 URL 由平台管理，不能視為完全不留存。執行測試：`node --test tools/minimax-vision-bridge/server.test.mjs`。

## 測試帳號的雲端拉取串接

Railway 設定 `MINIMAX_PILOT_USER_ID`（僅測試帳號的數字 ID）及隨機的 `WISHLIST_MINIMAX_CALLBACK_TOKEN`（至少 32 字元）；Mac 在自己的安全環境中設定相同 token，執行 `node tools/minimax-vision-bridge/poller.mjs`。本機只主動向 Railway 領取任務及回寫結果，不開對外端口。`--once` 可處理一項後退出。舊 EClaw worker 會略過該測試帳號的 APP 照片，避免同一筆任務被兩個模型同時處理。

這只適用於單一測試帳號；關閉 Mac 時任務留在 Railway 排隊，超過租約才重領。正式對所有用戶開放前，必須確認 MiniMax 方案的服務用途、費用與隱私告知。不要把個人 Token Plan 當成正式服務配額。

## 行銷小助手 Beta（四張圖）

獨立的 `marketing-poller.mjs` 以同一把既有 callback capability，主動向 Railway 的 `/api/internal/marketing/next` 領取已確認商品。只對 `MARKETING_ASSISTANT_ENABLED=1` 且 `MARKETING_ASSISTANT_PILOT_USER_ID` 指定的測試帳號開放。每張原始照片仍由 Flickr 私密保存；Mac 暫存原圖、Apple Vision 切出的商品像素與背景生成檔，完成或失敗後刪除本機暫存。MiniMax 生成四個**沒有商品的背景**，本機把賣家的原始商品像素合成上去並印上「AI 行銷示意」，避免 image-to-image 改動商品本體；若平面商品或複雜照片無法可靠去背，改把**完整原始照片**置入 AI 背景相框，不捏造商品輪廓。再產出可編輯的繁體中文文案。四張圖全部保存到私密 Flickr 並且賣家確認後，後端才把選用圖附到公開刊登。一次免費調整只重做指定槽位，其他圖保留。

本機常駐工作器使用 `com.hankhuang.wishlist.marketing-poller.plist` 與 `run-marketing-poller.sh`；後者每次啟動都從既有 macOS Keychain 讀取 token，plist 與 Git 不存值。macOS 背景服務可能無權讀取 Desktop 專案，因此 plist 指向權限 0700 的 `~/Library/Application Support/WishlistMarketing/` 獨立副本；安裝時將 `marketing-poller.mjs`、`marketing-outcome.mjs`、`ai-quota.mjs`、`marketing-compose.mjs`、`work-receipts.mjs`、`lift-subject.swift`、`run-marketing-poller.sh` 複製到該處，並將固定版 `marketing-runtime-package.json` 命名為 `package.json`，在該資料夾安裝 `sharp`。逐一比對副本與 Git 原檔雜湊，確認 `launchctl` 顯示 `running`，後續程式更新須同步該副本。安裝和日誌不得保存 callback token。單次隔離驗收：`railway run ... -- env DATABASE_URL=<隔離測試庫> TEST_DATABASE_URL=<同一隔離測試庫> NODE_ENV=test node mobile/scripts/marketing-four-local-e2e.cjs`。不應以生產資料庫執行這個合成照片測試。

若 Mac 離線或睡眠，Railway 工作會等待；最多重試三次，不應在 App 顯示假完成。

**生圖點數不足（2026-12-04）**：MiniMax 在付費點數不足時，會在生成前就拒絕（不扣點）。工作器把這種工作送回 `/defer`：工作回到排隊、不算一次嘗試，伺服器 5 分鐘內不再交出同一件，工作器也等 5 分鐘再取件。從第一次暫停起滿一天仍未恢復，工作改成 FAILED／GENERATOR_UNAVAILABLE，不扣賣家次數。App 和網站顯示「幾點起 AI 生圖暫停」。心跳檔寫入 `quotaProblem`、`quotaSince`、`nextAttemptAt`，監控會標成 `minimax_quota_exhausted`。只有整批都因點數被拒時才暫停；有部分成功或混合其他原因時照舊失敗。公開商轉與付費額度尚未開放，內測限指定帳號。

### 去背完整性檢查

Apple Vision 成功輸出仍可能漏掉電線、提把或配件。工作器會比較原照片與遮罩，若遮罩外仍有明顯連續細節，或遮罩尺寸／透明度／解碼不符，就沿用完整原照片相框排版；四種背景、私人儲存、一次免費調整及人工確認流程保持。這是保守的拒絕檢查，沒有偵測到邊緣不代表所有物件都已保留，賣家仍須對照原照檢查。低對比、透明或模糊細節仍可能需要人工確認。

執行 `node --test tools/minimax-vision-bridge/marketing-compose.test.mjs`，核對完整遮罩、遺漏黑色／亮色電線、分離配件、無效遮罩、完整照片四角與電線像素及四張不同背景。更新後必須將 `marketing-poller.mjs`、`marketing-outcome.mjs`、`marketing-compose.mjs` 與 `work-receipts.mjs` 同步至既有 WishlistMarketing 私有安裝副本，核對雜湊並安全切換該工作器；單獨部署 Railway 不會更新 Mac 上的處理程式。

## 外部二手來源的私有 AI 補充

外部來源另有獨立的 `MINIMAX_EXTERNAL_CANDIDATE_AI_ENABLED=1` 開關，預設關閉。須先在後台建立並核實來源、圖片重用與 AI 處理授權，再升級本機 poller，最後才可開啟；此功能仍使用相同的本機拉取通道與 worker token。工作器只從來源登記的 HTTPS 圖片主機下載，驗證公開 IPv4 並固定連線位址，不把 bearer token 送給來源；圖片只在本機暫存，完成後清除。模型補充結果僅回到後台待審候選資料，不能自行新增公開商品、售價或賣家資訊。具體限制與驗收閘門見 [外部商品來源契約](../../docs/external-supply-intake.md)。目前沒有因程式部署而自動加入任何真實雙北商品。

macOS 常駐工作器使用 `~/Library/Application Support/WishlistMiniMax/` 下的獨立程式副本；合併 Git 變更不會自動更新該副本。副本至少包含 `poller.mjs`、`server.mjs`、`work-receipts.mjs`、`ai-quota.mjs`、`vision-outcome.mjs`。MiniMax 額度用完或限流時，照片辨識會呼叫 `/defer` 把工作放回排隊，並等 5 分鐘再取件，不會判失敗。每次變更圖片橋接器後，應在安全時段核對並更新該副本、重啟單一 Wishlist.ai LaunchAgent，再執行明確 opt-in 的 `node tools/minimax-vision-bridge/runtime-external-image-smoke.mjs`。此 smoke 先確認安裝副本與專案程式雜湊相同，再從固定提交下載本專案自製檯燈圖並核對影像雜湊，最後用**安裝副本**呼叫 MiniMax；只接受有圖片證據且不自行推測外部來源售價／新舊的結果。測試不建立來源、候選或公開商品，也不向 Railway 寫入；它會消耗一次 MiniMax 模型呼叫，需人工明確執行。通過此項仍不能取代真實授權來源及其售出更新的驗收。

## 舊本機概念驗證

原先的 `server.mjs` 仍可做單機概念驗證；請不要將其回環端口公開。新增的 poller 仍需 Railway 部署與兩端一致的私密設定，才算完成端到端串接。

Mac 要保持開機、連網且不進入系統睡眠，螢幕可以關閉；MiniMax 登入及 Connector broker 也需有效。先用測試帳號、單工、人工核對回覆；正式公開使用前須確認 MiniMax 方案適用性、費用與風險。MiniMax 官方 [Token Plan FAQ](https://platform.minimax.io/subscribe/token-plan) 將其定位為個人互動使用，建議正式環境採按量付費。

## 商品說明與「賣家待確認」分開（2026-12-26）

`LISTING_PROMPT` 要求 `description` 只寫商品本身，賣家刊登前要確認的事放 `uncertainties`。伺服器收結果、讀舊草稿、公開刊登時都會再分一次（`server/src/lib/listingSellerChecks.ts`），所以 Mac 上的副本還沒換也不會公開那段。更新時照上面的步驟換 `~/Library/Application Support/WishlistMiniMax/server.mjs`（先把原檔另存 `server.mjs.pre-…`），再重啟 `com.hankhuang.wishlist.minimax-vision`；要退回就把另存的檔放回去、再重啟一次。

## 完成工作量收據

`poller.mjs` 與 `marketing-poller.mjs` 在伺服器以 HTTP 204 接受完成結果後，透過 `work-receipts.mjs` 寫一筆本機匿名收據到 `~/.local/share/minimax-worker-receipts/<worker-id>/`，供 MiniMax worker 監控統計。收據只有工作 ID 的 SHA-256、指標與時間，不含工作 ID、圖片網址、提示詞或結果。失敗的工作不寫；寫入失敗不影響工作，只會暫停 `alive` 心跳，監控就不會把那段時間當成 0。

`work-receipts.mjs` 要和 poller 一起更新到安裝副本（`WishlistMiniMax/` 與 `WishlistMarketing/` 各一份），否則工作器會啟動失敗。執行 `node --test tools/minimax-vision-bridge/work-receipts.test.mjs` 驗證。
