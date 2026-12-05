## Visible marketing-image disclosure — 2.0.729

Verify known AI_MARKETING cover and mixed detail media in Traditional Chinese and English, preserving ID-bound image URLs and order. Verify the caption remains visible while loading/failing and clears for original-photo replacement. Unknown metadata is not inferred as AI. Read-only controlled HTTP metadata in a local fixture is presentation evidence, not a real provider-quality claim. Run meaningful caption regressions, full CI, actual browser, fresh actual729 icon/H review and exact deployment asset readback. Original32 native/provider/permission/account/failure/recovery requirements and human-only steps remain.

## 商品分享照片真實性 — 2.0.726

- 無照片的公開商品保留真實名稱、付費／贈送／未知價格與目前版本連結；不輸出網站通用圖或商品照片的替代描述，文字卡不宣稱大圖。
- 有原商品照片時優先使用原照片，不因行銷圖排序在前而改用它；僅有已選用行銷圖時說明標示行銷示意圖。商品詳細頁已選用 AI 圖的中英文替代描述同樣標示行銷示意圖。
- 草稿、失效、移除、售出及未知 ID 不暴露商品 metadata；原照片匿名可讀資格由原 media gate 判定，不改權限或擴大公開範圍。
- 實際 compiled SSR route／現有隔離 DB 比較改前與改後；瀏覽器查看符合公開資料契約的原圖商品及手動分享文字。分頁專用無照片／無地點 ACTIVE fixture 不符合正式公開 DTO，詳細頁拒絕為正確行為，不放寬 parser 或上架條件；其 SSR 僅作無照片 metadata 防禦核對。外部社群可能保留先前預覽快取，本次初始 HTML 不能冒稱已更新全部平台快取。
- 原 APP2.0.12 不改；保留全32項義務、付款暫停及待核跨端流程。發布前重新目視核對本版實際 icon 的 H。

### Original-platform subscription guidance — 2.0.723

- Verify Chinese/English instructions for premium, standard and unverified membership; collapsed by default, exact official help destinations, no account/session values or referrer, no payment action or mutation.
- Verify actual candidate and production Settings expansion, link opening, mobile wrapping/44px targets and unique Settings entry; reset temporary viewport after QA. Do not manage any real subscription.
- Original APP2.0.12 and backend unchanged; fresh actual build H review and CI required before merge/deploy.

### Return destination during login expiry — 2.0.720

Reproduce current-profile 401 and 404 while already on login with a safe next path. Wait for the router transition itself before asserting the destination; an earlier signed-out render can still contain the old URL. Verify my-listings, explore, settings and a valid chat room, and reject external, recursive login and malformed chat destinations. Preserve unrelated pending recovery records. Use the existing synthetic account for normal browser reauthentication, fresh actual-build H inspection, green exact-candidate CI and published bytes; native/backend remain unchanged.

### Known wishlist capacity — 2.0.717

Reproduce full100 overflow on714 (409 plus preserved pending journal). Verify100 server total with50 loaded items, last99→100 creation, full→fresh99 enablement, existing edits at capacity, original unknown create GET-only recovery, and open unsent draft preserved when a fresh count reaches100, no misleading edit guidance while an original operation blocks writes, and original photo recovery accessible at capacity. Verify real server pagination and public/hidden/private permissions. Concurrent server rejection remains authoritative; no unknown record is discarded. Run full client tests, actual browser operations, fresh built H inspection and exact formal asset readback.

### Meetup summary synchronization — 2.0.714

Verify that the chat summary and open dialog agree immediately after confirm/cancel and read-only original receipt recovery, without closing or waiting for polling. Reproduce on 711 before fixing. Retain the message draft, original request UUID/version and pending body; recovery sends no additional POST. Delay an earlier parent appointment GET until after the dialog reads the current result and verify that the stale reply cannot replace it. Run existing chat/meetup recovery, account departure, privacy and full client tests.

# Wishlist.ai Regression Test Plan

### Settings account-switch privacy — 2.0.711

- Reproduce old-account unsent name, nickname, address and birthday appearing after an in-place account switch, old profile retained on sign-out, and a previous in-flight save leaving the replacement account busy. Verify no old profile is exposed during the transition render.
- Keep the replacement account editable without borrowing old cleanup acknowledgements. Held old edit/save/display/recovery callbacks must have no effect. Returning to the original account reads its original receipt and clears only that exact encrypted record, without another POST.
- Same-owner token refresh and safe rereads retain unsent drafts. Verify the actual Settings component against isolated real handlers and synthetic accounts; record the controlled account-switch harness scope separately from normal production login. Run full Web tests, fresh actual-build H inspection, exact-candidate CI and published byte readback before release.

### Original wish update recovery — 2.0.708

- Reproduce a committed PUT with lost reply, reload a fresh root and verify the original target/fields remain in encrypted scoped storage. All new writes remain disabled; GET-only current state does not claim a historical update receipt.
- Verify full multiline notes, nullable fields, zero USD budget, strict ACK target/fields, current 404 vs failed reads, explicit exact-record cleanup without another mutation, cleanup failure, unavailable/corrupt storage, another tab replacement and late old-account results.
- Distinguish a confirmed write from a failed later read. Exercise both languages and narrow-screen recovery with real compiled handlers and isolated PostgreSQL; preserve the before-fix reproduction and exact-candidate CI/deployment readback. Permanent-deletion execution requires its existing explicit human confirmation and is not implied by these non-destructive checks.

### Saving and sharing a product; sharing a wish — Web 2.0.856, APP 2.0.23

- Every product's own page or dialog — a listing (`/listings/:id`), a public-source or partner product (`/products/:kind/:id`, and the product dialog in Explore and on the signed-in home), and the three product pages in the APP — carries the same pair: 加入願望清單 and 分享商品. Explore's list cards carry the bookmark on the web and in the APP.
- 加入願望清單: one wishlist adds directly; several ask which. The result is said beside the button on a product's own page (in the APP the list chooser opens over the product page on both iOS and Android). Signed out, the button leads to sign-in; on the web a product page is returned to afterwards.
- 分享商品 hands on `看看「名稱」｜價格` and, on the next line, the address of the product's page. That page opens without an account. The words are the same from the web page and the APP; a browser without a share sheet copies them, and one that can do neither shows them to copy by hand.
- 分享這個願望 (the APP's 願望 tab and the web's 我的願望): the owner first sees the exact text and address, then shares or copies. The address is `/shared-wishes/<token>`; only the server makes the token and only the owner is given it. Opened without an account it shows the wish's name and budget and nothing else: never the photo, notes, links, the list or the owner. Editing the wish shows there; deleting the wish ends the address; a made-up address reads as a wish that is gone.
- Check the link previews (the first HTML of `/products/:kind/:id` and `/shared-wishes/<token>`), and that analytics receives only `/products/item` and `/shared-wishes/item`.

### Auto-ask for new giveaways and the draw — Web 2.0.863

- 贈物通知 takes `autoAsk`; there is no text to write: Wishlist asks every gift in its own words (Hank: 「顯示統一由wishlist 負責代問即可 不然多個代問會出現衝突」). Since Web 2.0.864 / App 2.0.25 (Hank 2026-11-30: 「贈物代問應該限制要拔除變成無限制」) clients read and save with `?v=2`: the answer is exactly `types, email, emailAvailable, pushDevices, updatedAt, autoAsk` and the PUT body is `{types, email, autoAsk}`. Without `?v=2` the older nine-field answer (askPerDay, askedToday, allowance) is still served for Web 2.0.863 / App 2.0.24, and their four-field PUT (askPerDay ignored) and Web 2.0.862's two-field PUT still save. Any other query is refused (400).
- With auto-ask on, a new public-source gift of a followed kind gets a room for the person at once (the gift worker, every two minutes): 「想索取這件贈物（由 Wishlist 自動代問）」, consent given, with no daily limit and no inquiry used (asking about a gift by hand uses none either; a priced item still uses one). Turning auto-ask on, or following a new kind, never asks about gifts that arrived before. The gift notice adds 「已送出代問請求」.
- One comment per gift: the first room to be prepared counts every other fresh room waiting on that gift (not QA accounts) and the server writes one text for everyone, quoting nobody's question: 「您好，請問「<item>」還在嗎？目前有 N 位 Wishlist 使用者透過自動代問想索取，若您願意贈送，我們會抽籤選出一位。謝謝。」 (or 「其中 M 位是自動代問」; one person: 「有 1 位…若您願意贈送，請回覆告訴我們。」). While that room is reserved, the others answer `GIFT_ROUND_RESERVED`; when it is delivered they join it (same receipt, own questions) and the relay list no longer shows them.
- A room prepared after that comment joins the round (`noSend: JOINED_ROUND`, a 「已有人排隊，已幫你加入抽籤」 notice). A room prepared after the draw is not asked (`noSend: QUEUED_AFTER_DRAW`), gets 「已有人排隊…這次沒有幫你代問」 (nothing was used, so nothing is given back); auto-ask after the draw creates nothing. For a gift (mobile/shared/sourceGift.ts, the server's price rule) the web chat and the app room show 「贈物代問不限次數，也不用代問額度。」 instead of the weekly allowance, and the opening note says Wishlist asks in its own words without the person's text (Web 2.0.865).
- A seller reply recorded on any room of the round goes on the first room and is copied to every room. `giftDecision: 'GIVE'` (relay tool `reply --give`) draws one delivered room at random, once; every entrant gets a won / not drawn notice (new push kind `GIFT_ROUND`, opened as the source room). `GIVE` on anything but a gift round's room is refused and records nothing.
- Rooms show their place only when asked with `gift=1` (`giftRound: {status, entrants, drawnAt}`); older web and app parsers never see the field. The web chat and the app room show a status line.
- Web: the notice settings open in a dialog with one fixed save button; 設定 › 通知 shows a summary. Reads and saves that fail are repeated by themselves (「正在重新讀取…」「正在重新傳送…」); no 「重試」 wording. The 贈物專區 panel uses the explanation style of 高CP激推 with an ink button.
- App (next app release): 贈物通知 card in 通知設定 (saving asks for notification permission in the same tap when this phone is not registered), the 贈物專區 card in 探索, a `kind:'gift'` push opens that product, and the room shows the round status.

### 贈物專區 and giveaway notices — Web 2.0.862

- A product given away (a price of exactly 0: a listing, an external candidate, or a source whose price says 免費贈送／贈送／免費／0 元, optionally followed by a note in brackets) is listed in 贈物專區 (`main=gifts`) instead of its own category; its sub-category is the product's own main category (`gifts/home` for a free sofa). 1 元, an unstated price and 免費運費 are not giveaways. The zone sits before 其他商品 in the category picker on the web and in the installed apps, which read categories from the server.
- 0 元 shows as 免費贈送 (Free) in the list, the product details, the map preview, the home page matches and shared links.
- 設定 › 通知 and the panel at the top of 贈物專區 let a signed-in person choose the kinds to follow and, with a verified email, an email as well. Saving replaces the whole choice (`PUT /api/notifications/gift-watch`, `{types, email}`); an unknown or repeated type is refused. Following a new kind, or switching email on, starts from that moment: earlier gifts are not told about.
- Every two minutes the server records the gifts that are public in the zone for the first time and tells each follower about the new ones of their kinds, once: one app push for everything new, at most every 15 minutes (`贈物專區有新的<kind>：<title>`, or the count), and one email listing them, at most every 3 hours. A product older than 7 days is not news. A push still waiting when the kind is unfollowed is not sent; a failed email gives its gifts back to the next one.
- Installed apps before the next app release show the push as a system notice when the app is in the background; it carries `kind:'gift'`, which they do not route yet.
- The account deletion inventory counts a gift follow under 通知偏好 (its keys are unchanged for released apps).

### A tapped notification opens what was tapped — App (next release)

- Hank 2026-12-05 (Android, App 2.0.26): tapping the 贈送冷凍庫 gift notice at 15:59 opened the 輕型雙槽洗衣機 he had tapped at 11:39; production logs show the App asked only for the washing machine and never for the freezer. Cause: the App saves a tapped target so an open interrupted by sign-in or by the app closing can finish later; that saved copy could be read while a new tap was still being saved, or stay behind after its open, and was then opened instead of the new tap.
- Now (`mobile/src/nativeNotifications.ts`): the target tapped last stays in memory until it opens and is retried first; the tap that launched or woke the app is handled before any retry; a saved copy is kept per account (`…target.<account>`), carries its tap time, and only stands in when no tap arrived while it was read, and only for 30 minutes (older copies, and the one shared copy 2.0.26 and earlier saved without a time, are dropped unopened); only a real tap counts as newer, a retry keeps its tap's time; a queued retry past 30 minutes is dropped; 403/404 ends that notice (asked once) unless the client or account changed meanwhile; a retry started for an account or client that has since changed stops; the single queued open favors the account signed in now; the account is checked again right before the screen opens. Applies to every notice kind (gift, chat, 代問). Unchanged: a gift whose product cannot be read (including offline) opens 贈物專區 of its kind.
- Tests: `notificationTapNewestTarget.test.ts` (13) — launch from the freezer tap before sign-in with the washing machine saved by 2.0.26 → freezer; launch signed in with a washing machine saved a minute ago → freezer only; a saved target from 4 hours ago → nothing opens; a recent interrupted tap → still opens; two taps while open → each once; another account's notice while this account's 代問 tap waits offline → this one opens when back online, the other is never looked up; the account changes while an open finishes → nothing opens; one tap from both the listener and the launch response → looked up and opened once; 404 → asked once; the client changes while a pending tap is retried → still opens; another account's notice before sign-in finishes → this account's saved tap still opens; a replaced client's late 404 → the new client still opens it; a retry started for the previous account → stops, the new account's own pending tap opens. Each protection was removed in turn to confirm a test fails (the other-account guard in memory is also covered by the per-account copies).
- iOS simulator (QA `gift-push-tap-20261205`): on 首頁, tap a gift notice → 探索 opens that product's details; tap the next notice while the details are open → the details change to the new product.
- Reviewed by Codex three times (each round's findings fixed and given a test). Known limits: if the app process is killed in the moment between a tap and its save, recovery depends on the OS resending the tap; a gift whose product cannot be read opens 贈物專區 of its kind (unchanged).
- Not checked: Android device; tapping a notice while 通知設定 is open on iOS once stayed on 我的 (not reproduced a second time, not diagnosed).

### AI overload notices at every AI worker entry — Web 2.0.875 (App with the next release)

- Owner rule 2026-12-04 (design skill 「AI 額度用完或滿載，一定要讓使用者看到」): 「maxmini code現在token用完要等5小時 但應該要有明確的行銷助手過載顯示給用戶 並加入探針到中樞警告」; 「worker因為token用完都要有負載過重的回饋警示 以避免用戶抱怨沒有反應！！」. The MiniMax Code plan allowance runs out and resets after a while; image generation was refused, image reading still worked.
- **Server**: `GET /api/ai/status` per account (wishPhoto, listingPhoto, marketing → null or `{state PAUSED|OFFLINE, since, until, cause ALLOWANCE|RATE_LIMIT}`), only for features open to that account. Vision `POST /internal/minimax-vision/:jobId/defer` (body `{}` or `{cause}`): a wish goes back to PENDING/MINIMAX_RETRY (its daily allowance is not counted again), a listing photo to PENDING with MINIMAX_QUOTA or MINIMAX_RATE_LIMIT, an external candidate back with its attempt returned. Marketing defer takes the same body. A successful job ends the pause at once. Every page uses one pause start (the live pause, else the earliest recorded one: `marketingPauseStart`, `visionPauseStart`), so the account notice and each job's own status agree. `until` stays null: the recovery time is not known and is never guessed.
- **Workers**: `ai-quota.mjs` matches only whole MiniMax refusal phrases (allowance) or rate limits (including a structured 429); the vision bridge names them VISION_QUOTA_EXHAUSTED / VISION_RATE_LIMITED, the poller defers with the cause and waits five minutes (a server without the route: the lease returns the job; it is never failed for a refusal). Install `ai-quota.mjs` and `vision-outcome.mjs` with the vision worker.
- **App and web**: the notice sits where people press, before sending: batch listing (top; uploads wait for the first reading), each finished photo's marketing assistant (above 生成四張行銷圖 and beside 免費調整一次), wish photo (App: list and beside the save button; web: in the photo form beside its submit). Wording (shared `aiQueueCopy.ts`): 「HH:MM 起行銷小助手滿載（AI 生圖額度用完），恢復時間還不確定。現在送出會先排隊並先算入本月次數，恢復後會自動生成；一天內沒有恢復就停止，這次不算。」, photos 「…照片可以先拍先存，恢復後會自動接著辨識，不會多算辨識次數。」, wishes 「…願望會先存好，…不會重複扣辨識次數。」, the free adjustment 「…送出就會用掉這次免費調整…」, rate limit 「滿載（AI 服務忙線）」, unreachable 「連不上 AI 服務」 (no one-day limit there).
- **Hub**: EClaw #5561 makes `minimax_quota_exhausted` (worker-bad-<id>, MiniMax 額度用完) a red alert; it clears when the monitor stops reporting it (the worker heartbeat's quotaProblem ends with the next success).
- **One order for the notice and every job** (found on the App walk: the page said 「22:37 起 AI 辨識滿載」 from a recorded pause while a card below said 「23:02 起連不上 AI 辨識服務」): a pause the worker reported just now, then a worker that stopped calling (unreachable), then a pause recorded in the database. Every waiting photo / marketing job takes the lane's recorded pause, not only the deferred one. A marketing job's one-day stop is said when that job itself was deferred (`queue.stopsAfterDay`), whatever state is shown; a job only waiting behind the pause gets no limit promised.
- A finished job ends a pause recorded before it (`noteLaneRecovered` keeps `recoveredAt`); jobs deferred earlier then show as waiting their turn, not 「滿載」. A card never falls back to its own deferral time (the notice ignores records over a day old, so the card does too), and a failed read of the record keeps the live state instead of dropping the queue.
- Uploads wait for the AI status only where AI reads the photos (an account without photo AI uploads at once).
- The authorized-feed cron image copies `ai-quota.mjs` with the vision bridge's `server.mjs` (it imports it).
- Release gate (simulated on a local real server: the vision worker's refusal + a paused marketing job): web batch page, marketing assistants and the photo wish form (web test) show the notice; App batch listing (top and each waiting card), marketing assistant (pre-send and the waiting job), wish list and the wish form beside 「儲存後開始 AI 辨識」; times agree everywhere; no 「稍後再試」. Shots: `Wishlist/QA/queue-status-20261204/shots/overload-web`, `overload-web-2`, `overload-ios`.
- Tests: server `aiQueueStatus.test.ts` (cause, recovery, deferral body), `minimaxRecognition.integration` (vision defer, `/api/ai/status`, restart), marketing/listing integration; worker `vision-outcome.test.mjs`, `server.test.mjs`, `marketing-outcome.test.mjs`; App `aiQueueCopy.test.ts`; web batch page, marketing assistant, photo wish form.
- Review (Codex, 2026-12-04) fixes are in; left: an external candidate whose third lease runs out still fails (lane switched off in production); a failed free adjustment still uses it (stated on screen); EClaw recognition's reclaim may pick up a MiniMax wish lease (pre-existing, speculative).

### AI queue status, marketing generator pause, buttons that did nothing — Web 2.0.873 (App with the next release)

- Owner requests 2026-12-04: 「AI排隊那邊增加智慧顯示排隊狀況」; 「行銷小助手按生圖後沒有給圖」; 「重試ＡＩ這個按鈕也無法按 用ＳＫＩＬＬ檢查有多少類似狀況」.
- Cause of no images: MiniMax refused image generation up front because purchased credits were short (nothing generated or charged); the worker failed each job as FOUR_SCENES_REQUIRED and the App showed only 「重新排隊生成四圖」 with no reason. 「重試 AI」 stayed on finished photos; the server returns COMPLETED/PENDING/PROCESSING unchanged, so pressing it did nothing.
- **Queue status**: `GET/POST /api/listing-media/:id/ai-draft` and `GET /api/marketing/jobs/:id` add `queue {state WAITING|WORKING|PAUSED|OFFLINE, ahead, etaSeconds, since}` while waiting. `ahead` follows the worker's claim order (createdAt, then id; a photo whose lease ran out counts at its place). OFFLINE = no worker call for 3 min (photos) / 8 min (marketing); a claimed job always shows WORKING; past the usual time no estimate is shown. Wording is shared by the App and the web (`mobile/shared/aiQueueCopy.ts`, zh/en): 「AI 排隊中，前面還有 N 張照片，預計約 X 分鐘完成」 (a photo's place is only promised among photos; the worker also serves other kinds), 「HH:MM 起 AI 生圖暫停，恢復時間還不確定。恢復後會自動接著生成，不用重新按。…」. No 「重試／稍後再試」.
- **Marketing pause**: worker → `POST /api/internal/marketing/:id/defer` when the whole batch was refused for credits: back to PENDING, attempt returned, `generatorPausedAt` (first start, kept across retries) and `claimableAfter` (+5 min, held by the server) — migration `20261204200000_marketing_generator_pause`. A day after the pause began the job becomes FAILED/GENERATOR_UNAVAILABLE (in `/next` or when the seller reads it). A recovered lease clears the pause. The worker never fails a job when the deferral gets no answer; the heartbeat writes `quotaProblem/quotaSince/nextAttemptAt` (monitor: minimax_quota_exhausted). Failed jobs say why and that no use was counted; the pointer to the button only shows while it can be used.
- **Buttons**: App 「重試 AI／重試儲存照片」 → only for FAILED/SKIPPED (「重新辨識」「開始 AI 辨識」) or an unsaved photo (「重新上傳照片」), hidden after three recognitions (`retryLimitReached`, or `aiDraftAttempts` in recovery rows); a lost reply is checked with a read before anything is said. Web 「已儲存」 is status text; while any draft saves, actions that would silently refuse (including 使用目前位置 and the marketing button) show disabled.
- Tests: server `aiQueueStatus.test.ts`, `marketingAssistant.integration` (defer, claim-after, pause start, a day after the pause, recovered lease, id order), `listingMedia.integration` (place in line, stalled photo, retry limit); worker `marketing-outcome.test.mjs`, `work-receipts.test.mjs`; App `aiQueueCopy.test.ts`; web `MarketingAssistantWeb.test.tsx`, `ListingBatchPage.test.tsx`. Each new test fails on the old code.
- Reviews: Codex (2026-12-04) whole-class search for buttons that do nothing (21 confirmed, 7 likely; the ones outside the batch page and marketing assistant are left for a follow-up) and two independent reviews of this diff. Second review fixes: the one-day limit also holds at claim time; a read that ends a paused job re-reads the state; deferral calls time out in 20 s so three tries end inside the lease; the migration backfills a pause recorded before the columns existed; after a lost reply the App reads the state up to three times and re-sends only if nothing changed. Known and left: a third claim whose lease is recovered first still ends as WORKER_TIMEOUT; a paid use reserved for a job that failed is not returned if the seller deletes the draft before reconciliation (pre-existing).
- Web walk (local real server + synthetic seller, headless Chrome, 390/768/1280, no horizontal overflow): `Wishlist/QA/queue-status-20261204/shots/web`, `web-offline`.
- App walk (iOS simulator through the simulator queue, Debug QA build with this JS, same local server, 2026-12-04): first photo 「你的照片排第一個」, second 「前面還有 1 張照片」, no recognize button on waiting or finished photos, 「重新辨識」 only on the failed one, marketing paused 「21:51 起 AI 生圖暫停…」 (after a real MiniMax credit refusal deferred by the new worker against the local server) and failed with its reason. Found and fixed in a follow-up: the paused status sat under a spinner. Shots: `Wishlist/QA/queue-status-20261204/shots/ios`.
- Not covered here: production MiniMax credits (the owner tops up); Android.

### Photo AI drafts work again — Web 2.0.872 (server and Mac workers)

- Owner question 2026-12-04 「為甚麼拍照刊登的ai worker壞了也沒有任何警示通知? 壞多久了?」: a photo uploaded from the App asked for an AI draft; the Mac vision worker claimed it 3 s later, its `GET /api/listing-media/:id/image` answered 404 and the draft failed (again 1.6 min later). Last successful draft 2026-10-26; nobody used the feature between 10-28 and 12-04 (only the pilot account may).
- Cause: listing photos are stored on Flickr, which serves a just-uploaded photo's full-size rendition only after a short while (production probe: 2 s and 7 s after upload failed, 38 s worked). The thumbnail was readable at once.
- **Server**: for 10 minutes after upload the bytes this server sent to Flickr (WebP) stand in when Flickr cannot serve a rendition yet, only after the same access check, as `image/webp` with `Cache-Control: private, no-store`. Test: `listingMedia.integration` "serves a just-uploaded photo…" (fails on the old controller).
- **Workers** (`tools/minimax-vision-bridge`): for listing photos only, the vision worker retries `IMAGE_FETCH_FAILED` after 5, 15 and 30 s (a backstop; other job kinds are not held up). The vision and marketing workers write `vision-heartbeat.json` / `marketing-heartbeat.json` (lastPollAt, lastPollStatus, lastItemAt, lastError, lastErrorAt; fixed codes only), which the MiniMax worker monitor already reads, so a failure with no later success shows as degraded and the hub alerts. Tests: `server.test.mjs`, `work-receipts.test.mjs`.
- Review (Codex, 2026-12-04) fixes: the stand-in is remembered only after the database keeps the upload, and is not served if the photo was removed while Flickr was being asked; per-write temporary heartbeat files; the marketing worker's photo download failure is named as such.
- Not covered: a real phone upload through the App on production after deploy (checked separately by a production probe and the worker's heartbeat).

### Back returns to the previous step — Web 2.0.871 (App with the next release)

- Owner rule 2026-12-03 「返回是回到上一動 不是跳轉到其他地方」, after back from a 代問 opened in 探索 landed on the 社交 inbox. An audit listed every back control on the App and the web.
- **App**:
  - Chat and 代問 rooms are drawn by App over the screen that opened them; nothing switches to 社交 anymore. Closing a room returns to the room it was opened from (a room opened from another room's 賣場 brings back that 賣場 and product), otherwise to the opener, which reopens what it had to close first. iOS shows one modal at a time, so a room closes first and only then calls back.
  - Opened tabs stay mounted (hidden ones are `display:none`; 社交 does not poll while hidden), so returning keeps their filters, scroll and open items.
  - Every tab change is remembered. Android back goes to the previous tab, and 探索 opened from 首頁/願望/a gift notice shows 「返回<tab>」 and goes back there. One App-wide Android back listener (`backLayers.tsx`) closes the newest inner step of the tab on screen first: explore map, opened wish list, sign-in sub-pages.
  - Modal back steps one level: category → filters, account security sub-page → 帳號安全, billing plan → all plans, composer step → previous step, expiry picker, my-listing editor, guest 賣場 ↔ product.
  - 探索: a product opened from a 賣場 goes back to the 賣場, and a report goes back to its product.
  - A cancelled account deletion returns to 我的 › 帳號安全, and 進階模式 returns to 連續拍照刊登.
  - Labels name the real destination: 「返回探索」 for notification settings opened from the gift card, 「返回」 when it varies.
- **Web**:
  - `useGoBack(fallback)` goes back in history when there is an in-app previous entry, otherwise `replace`s to the parent. It is used by chat and 代問 rooms, 賣場, friend profile, my listings, API docs, changelog, 404, privacy/terms and settings sub-pages.
  - Sign-in success replaces /login.
  - 探索 keeps the open item in the address (`open=<key>`, replace), so history back from its 代問 shows it again over the same search.
- **Release gate**:
  - App: `backNavigation.test.tsx` (layer order and the App contracts), plus the updated `authScreen.test.tsx`, `guestEntry.test.tsx`.
  - Web: `goBack.test.tsx` and the page tests (arriving from A and pressing back returns to A; opened directly, back falls back to the parent), plus `ExploreDiscoveryPage.test.tsx` (`open=` kept and reopened).
  - iOS simulator walk (QA/back-nav-20261203): 探索 → 贈物 → 代問 → 返回商品 reopens the item, then back to the list; 社交 → room → 返回 → inbox; the explore filter is kept across tabs; the sign-in sub-page 返回 steps back.

### 代問 inbox: newest first, with times — Web 2.0.870

- Owner report 2026-12-03: the Wishlist AI 代問 list showed no time and its order was unclear. `GET /api/source-leads/inquiries/mine` was ordered by room id (a UUID, so effectively random). It now returns rooms newest activity first, each with `activityAt`: the latest question sent or changed, seller reply or send receipt, else the room's creation. Opening a reply (the read marker) is not activity. The cursor is still the last id of the previous page; a cursor no longer in the list ends it. Older Apps ignore the new field and get the new order.
- App inbox cards (both sections) show the time in Taiwan time: today 14:05, 昨天 14:05, 12/1 14:05, 2025/12/1. Person chats used to show only the hour and minute even for old messages. The web shows the full Taiwan time like person chats.
- **Release gate**: `inquiryInbox.integration.ts` (27 rooms across two pages, newest first; a seller reply moves a room up, reading does not) fails on Web 2.0.869; `inquiryInbox.test.ts`; web `ChatPageSourceInbox.test.tsx` (time shown, server order kept); App `inboxTime.test.ts`.

### Followers no longer see the gift-zone intro; 尊榮 for test accounts — Web 2.0.869

- Owner request 2026-12-03: someone who already follows gift kinds is not shown the 贈物專區 intro card (「免費贈送的好物都在這裡…關注贈物通知」) again. Web and App read `GET /api/notifications/gift-watch?v=2`; the card shows to visitors, to people who follow no kind and when the read fails, and stays hidden while the read is in flight. Its safety line moves to the web footnote / the App 說明 sheet. The setting is read again after the gift dialog (web) or 通知設定 (App) closes.
- `PREMIUM_TEST_USER_IDS` (comma-separated user ids, production: the owner's test account) gives 尊榮 without a store receipt: a Play license tester's test subscription lapses after about 30 minutes, so a receipt can never keep a test account on 尊榮. Only `verifiedPremium` changes (unlimited 代問, 100 marketing uses a month); no purchase row or permanent credit is made.
- 尊榮 quota cards (App 方案卡, App and web inquiry allowance) no longer show the free plan's Monday reset line.
- **Release gate**: `ExploreDiscoveryPage.test.tsx` (a follower sees no intro and gets the footnote safety line) fails on Web 2.0.868; `monetization.integration.ts` (a listed account is 尊榮 with no purchase, another is not) and `billingAvailability.test.ts` (the id list) fail on 2.0.868; App `giftWatch.test.ts` and `billingBalance.test.tsx`.

### Test accounts stay out of gift rounds — Web 2.0.868

- Owner decision 2026-12-03: Hank's own account stays a test account for the relay and its gift auto-asks are never sent. Before this, the server only knew QA accounts by their e-mail or name, so his auto-ask rooms would have been counted in another person's gift comment (「目前有 N 位…」) and could have joined and won the draw.
- `TEST_BUYER_USER_IDS` (comma-separated user ids, production: Hank's account) marks more test buyers. A test buyer's room is not counted in a gift's comment, does not join the round when it is delivered and is not drawn; the admin inquiry list reports `buyerTest: true` for it. Its room is still created and stays waiting, as before.
- **Release gate**: `giftRound.integration.ts` (an account named in `TEST_BUYER_USER_IDS` is not counted and never joins the round) fails on Web 2.0.867 (it counts 3 instead of 2); `giftZone.test.ts` checks the id list.

### Gift email links open the product — Web 2.0.867

- Owner report 2026-12-01: a link in a 贈物通知 email showed 「探索連結參數不正確」. The email used the catalogue's `detailPath`, an internal explore query (`/explore?view=source-leads&source=<id>&presentation=1&photos=2&approximate=1&unlocated=1`), which the legacy explore page refuses.
- Emails now link each gift's own page (`giftNotice.ts productPagePath`, the share address): `/products/source/<id>`, `/products/external/<id>`, `/listings/<id>`; anything else links 贈物專區. `detailPath` is never put in a message.
- Links already in inboxes: `/explore` with exactly the catalogue's detail query (`view=source-leads&source=<uuid>[&presentation&photos&approximate&unlocated]` or `view=external&external=<uuid>`) redirects to that product page, for visitors too (`catalogDetailRedirect`, guest page rule). Any other explore address is unchanged.
- **Release gate**: `giftEmailLinksBrowser.integration.ts` runs the real gift worker, takes the email it writes and opens its product link and the old-format link in Chrome against the built web page; both must show the product, never a parameter error. It fails on Web 2.0.866.

### Threads as a source and a relay platform — Web 2.0.866, App 2.0.25

- Owner request 2026-11-30: 「將 thread 收錄到開發二手商品來源以及聊聊代問」. Threads posts are imported like Dcard posts (archive id `TH<post code>-NN`, canonical URL `https://www.threads.com/@handle/post/<code>`; no server change is needed to store or publish them).
- Relay: `THREADS` / `THREADS_UI` / `PUBLIC_COMMENT` on `www.threads.com/@…/post/<code>` only (not threads.net, not the bare host, not a profile or media page), 500 characters, account reference `threads:…`. The reply goes under the original post from our signed-in Threads account; the author answers in the same thread.
- Clients ask with `relay=3` (Web 2.0.866, App 2.0.25) and accept `THREADS_UI`. `relay=2` clients (Web 2.0.861–2.0.865, App 2.0.24) reject unknown channel names, so a room delivered on Threads answers them `FACEBOOK_UI` (they never show the name); `relay=3` gets the real channel. The receipt endpoint accepts `relay=2` or `3`, anything else 404.
- The chat's opening note for a Threads item says our Threads account replies under the original post with the question as written.

### Buyer questions relayed on every listed platform — Web 2.0.861

- An item from 露天, Dcard, 旋轉拍賣 or 蝦皮 can be asked about like a Facebook item. The route is bound on the item's own page (the exact canonical URL, no query or fragment) with that platform's channel and kind: 露天 `RUTEN_UI`/`PUBLIC_QUESTION` (the item's 問與答), Dcard `DCARD_UI`/`PUBLIC_COMMENT` (a comment on the original post), 旋轉拍賣 `CAROUSELL_UI` and 蝦皮 `SHOPEE_UI`/`PLATFORM_CHAT` (the platform's chat with the seller). The account is an opaque `actingAccountRef` with the platform's prefix (`ruten:…`, `dcard:…`, `carousell:…`, `shopee:…`); a Facebook page id, another platform's prefix, another kind or another URL is refused.
- `prepare-transfer` and `transfer-preflight` return `platformMessage` (not `publicComment`) with the server-written text: the same words as a Facebook comment, our item name and the buyer's question as written. 露天 holds 250 characters: a long item name is shortened with … first (to no fewer than 12 characters), and only a question that still does not fit is left out (`buyerTextIncluded:false`, the fixed sentence). A question with contact details is never published, as on Facebook.
- `transfer-issue` accepts `PLATFORM_MESSAGE_REJECTED` with the route's `actingAccountRef` (a chat has no comment number; `commentId` is optional). It stops further sends (`DELIVERY_REQUIRES_REVIEW`), and the buyer sees the review state, never the Facebook rejection notice.
- A seller's reply is accepted for the delivered round and the same seller even when the route was checked more than 24 hours earlier (sellers answer days later); the reply must still be recorded within 48 hours of being received.
- Installed apps before 2.0.861 accept only `FACEBOOK_UI`, `ECLAW` and `EMAIL` as a delivery channel and never show it: a room delivered on a platform still opens in them (the server answers `FACEBOOK_UI` unless the request carries `relay=2`). The web from 2.0.861 asks with `relay=2` and accepts the four platform channels; the receipt endpoint accepts `relay=2` and refuses other values.
- `GET /api/source-lead-admin/relay-identity` adds `platforms` (platform, channel, kind, host, character limit, account prefix); its other fields are unchanged.
- The buyer chat's opening note names how this item is asked: the Facebook page's public comment, 露天's 問與答, a Dcard comment, or the 旋轉拍賣／蝦皮 chat; anything else says our account on the source platform contacts the seller.

### Buyer questions relayed as written, Wishlist.AI first — Web 2.0.860

- The relay comment quotes the buyer's question unchanged after our item name: `您好，請問「<item>」還在嗎？有買家想問：「<question>」謝謝。` Several questions in one round are each quoted. Line breaks become spaces (a line break would send the comment early) and the buyer's 「」 become 『』. The buyer's name, account and contact details never appear.
- A question holding a phone number (also written with dashes, spaces or dots, or +886), e-mail address, LINE ID or handle, or link, or longer than 300 characters altogether, is not published: the comment falls back to `您好，請問「<item>」目前仍在售嗎？售價及取貨方式為何？謝謝。` and the payload says `buyerTextIncluded:false`. (The buyer chat already refuses phone, e-mail and LINE ID at ask time.)
- `GET /api/source-lead-admin/relay-identity` lists Wishlist.AI (preferred) and 兩隻小豬 (fallback); its top-level fields are still 兩隻小豬's so a relay tool from before 2.0.860 keeps working. A route may be bound to either page; any other identity is refused.
- A Wishlist.AI comment that Facebook rejects, or that the group holds for review, is recorded with `transfer-issue` and sends the same round back to WAITING_ROUTE once; preparing it again as Wishlist.AI is refused (`FALLBACK_IDENTITY_REQUIRED`) until the route is bound to 兩隻小豬, and the comment text stays the same. A rejection of 兩隻小豬 stops further sends as before, and "held for review" is not accepted for 兩隻小豬.
- The admin inquiry list carries `buyerTest` (QA accounts: reserved test e-mail domains, QA or 測試 or test in the name) and never the buyer's name, e-mail or phone.
- The buyer chat's opening note (web and APP) says the question is posted publicly on the original post, quoted as written, without account details, and asks for no phone, LINE or link.

### A shared link opened in a browser whose sign-in has ended — Web 2.0.859

- "Not signed in" is two visitors, and both must be checked: a browser that has never signed in, and a browser still holding a sign-in the server stopped honouring (a sign-in lasts seven days; the browser inside a chat application — Threads, LINE, Messenger — keeps its own, and is where a shared link is usually tapped). Plant the second with a stored session whose token the server answers 401 to; `QA/guest-product-page-20261129/tools/browser-check.cjs` does both against the published site or a local build.
- With an ended sign-in, `/products/:kind/:id`, `/listings/:id`, `/shared-wishes/<token>` and plain `/explore` stay where they are and show what a visitor sees: the name, price, photos and source link. The address does not change to `/login`, no 暫時無法載入商品 appears, and one notice says the sign-in has ended, that the page can still be read, and offers 重新登入. Signing in from there returns to the product, the listing or plain `/explore`; from a shared wish, or from `/explore` with a search in its address, it lands on the dashboard, because sign-in does not return to those addresses.
- A page about the account (`/`, `/wishes`, `/chat`, `/settings`, a legacy `/explore?source=…` link, …) still goes to sign-in with the notice 登入已失效，請重新登入後繼續 and returns afterwards. Another member's wishlists (`/users/<id>/wishlists`) are such a page: the lists are public to members, and the server refuses that read to a visitor. An explicit sign-out goes to the sign-in page from any page.
- Every route of `App.tsx` is listed as one kind or the other in `client/src/lib/guestPages.ts`; the test fails for a new route that is not. A page goes on the visitor list only when everything it reads is answered without a sign-in: check the server's route for each read (`server/src/routes`, no `authenticateToken`), then add the read to `client/src/__tests__/fixtures/visitorServer.ts`. `App.guestPages.test.tsx` opens every page on the list as a visitor and fails when one is sent elsewhere or asks for a read that is not there.

### Sign-in and account page links

- At 360–390px wide the sign-in button is visible without scrolling. The sign-in page holds the two fields, forgot password, the button, sign-up, the notice line and the two legal links, and nothing else.
- Each account page links only to its next steps and never to itself: forgot password → reset link, sign-in; resend verification → verification link, sign-in; reset password → new reset email, sign-in; email verification → resend, sign-in; registration → sign-in.
- Resend verification appears on sign-in only after an unverified rejection. Check both an email and a phone sign-in, in Chinese and English.
- The native app follows the same rule (`mobile/src/AuthScreen.tsx`). On a 320×640 device the whole sign-in screen fits without scrolling: brand, title, one line, the two fields with the password reveal, forgot password, the button, "還沒有帳號？建立帳號" and one line with the two policy links. Registration returns through "已有帳號？登入"; forgot password offers the pasted reset link; a rejected unverified sign-in and a new registration both land on the resend step, which offers the pasted verification link. A registration the service reports as already existing adds forgot password under its message. A signed-in person opening a recovery link sees that step and "關閉，返回目前帳號" only.
- The password fields start hidden: the QA input bridges and the Android smoke scripts address them as secure fields by their labels (`手機號碼或 Email`, `密碼`), so neither the labels nor the hidden default may change without changing those tools.

### Product notice visit lifetime

- The notice is one closed line under the sign-in and registration forms and never sits between the title and the fields. Until it is acknowledged the line carries a marker; opening it shows the full text and both choices.
- Reproduce storage failure, explicitly continue for this visit, then navigate login → registration within one App root. The notice stays collapsed and unmarked, original form input is unchanged before navigation and no authentication request is sent.
- A cold reload or new App root rechecks storage and marks the line again when no confirmed acknowledgement exists. A different validated service cannot borrow the visit acknowledgement. Busy form requests disable both notice choices. A remembered notice stays on the page, unmarked, and can be reopened.
- Verify confirmed persistence separately from visit-only continuation, with real browser storage restrictions in an isolated QA frame. Record the QA environment and build mode; do not claim a local development build is the published production bundle. Production readback checks the actual release and normal remembered flow.

### Every-release Web H icon review

- Inspect this version's actual `client/dist` logo, 512/192px PWA icons and 180px Web Clip icon at actual sizes and 32/48/64px. Compare applicable rounded/circle masks and available browser rendering. Preserve the true original canvas and fixed H color/opacity; no separate H row, band or footer, and no gift/bow overlap.
- Record the version-specific manual review under `client/icon-source/reviews`; keep evidence externally. The postbuild gate checks the version and actual artifact hashes against that review. Missing, pending, preview-only or stale reviews block publication. Hashes do not prove legibility; native OS installation lifecycle remains an independent parity requirement.

### Complete account deletion impact

- Compare all 23 categories and labels with original APP 2.0.12 and the real version-2 impact DTO. Counts are independent, include valid zeroes and must not be added into a deletion total.
- Verify an initial read failure followed by explicit GET recovery. A pending refresh prevents overlapping reads and deletion; a failed refresh preserves the old snapshot and typed proof but marks the snapshot unverified. A valid subsequent read replaces counts and restores preview eligibility.
- Reject missing or additional categories, strings, negative or overflowing counts and noncanonical timestamps. Ignore late results from a previous account. Read-only refresh must not confirm deletion, write a journal or send DELETE.
- Run Web tests and production builds, real impact-route integration tests, managed browser success/failure/recovery, exact-candidate CI and deployed readback. These read-only checks do not establish permanent-erasure acceptance.

### Account security page confirmation

- Chinese and English confirmations state the original effects on all sessions and personal API keys. Opening, cancelling, Escape and closing never send a security request, store a password or sign out. Focus returns to the original action.
- While confirming, original security inputs and sign-out/deletion actions are locked. A changed session discards the unsubmitted payload; a pending reload disables submission and still permits cancellation. Each explicit confirmation sends at most one original operation.
- In an isolated synthetic environment, verify wrong current password leaves the session valid, confirmed revocation signs out, and a committed lost reply performs only the original read-only session probe. Observe real browser results as well as unit/HTTP results. Changing a credential through browser UI still requires the human to enter and submit the new password.
- Verify the published bilingual dialog by read-only open/cancel operations. Do not change the real QA account password or revoke its sessions as production verification.

### Public friend wishlist target identity

- Actual authenticated social routes reject numeric suffixes, decimals, exponent syntax, leading zeros, zero, negative, whitespace and overflow with INVALID_INPUT / 400; no public-account aliasing. Anonymous requests remain 401.
- Valid IDs preserve public lists, exclude private lists and hidden items, return only the public DTO, and retain private/no-store. Unknown valid targets retain an empty collection.
- Verify formal friend search, public profile and public-wishlist navigation using existing synthetic QA data without follow, profile, wish, mail or payment writes; record any rate-limit or incomplete verification honestly.

### 已有照片的願望編輯

- 既有正常上傳的願望照片網址為 API 的 opaque image 路徑，不可當新增 AI 圖片驗證。編輯名稱、備註、參考連結、最高預算與幣別後，單次 PUT 只送可寫欄位，原照片、AI 狀態／參考價保持。
- 檢查 HTTPS 正式 media URL 及已允許的 DEV loopback media URL；重複保存只送一次。空名稱、錯誤預算及不安全參考連結仍拒絕，不因已有照片轉成「待辨識商品」。新增照片／圖片網址驗證不可放寬。
- 正式私有合成清單需重現旧版拒絕、最新版保存與正常重新讀取；原 APP12 同筆只讀核對名稱、備註、預算／幣別、參考連結與原照片，不改 APP。這不能代替未知回覆／刪除／隱私分享等獨立驗收。

### 設定頁窄螢幕語言標題

- 用實際 production build 核對 320px／390px：「語言」標題保持單行，語言按鈕可換列且高度至少 44px，整頁沒有橫向溢出；1280px 保持既有桌面排版。
- 展開進階、帳號安全與聯絡資料後，唯讀檢查欄位與按鈕邊界；不輸入或保存個資、不切換公開權限、不取得 API 金鑰、不提交密碼／刪除／付款。
- 截圖與驗收紀錄不得包含私人電話、信箱、生日或 API 指令；正式新版部署後再讀實際樣式与畫面，不能只用 DOM 標籤宣稱版面通過。

### 手動商品草稿與公開刊登（Web 2.0.609）

- `/sell` 的「手動填寫／儲存商品草稿」進入 `/sell/manual`；未登入時保留登入返回路徑。
- 使用 production build 實際查看桌面與手機的「確認並公開刊登」，核對可見文字與深色底、儲存草稿白底；同一按鈕不可同時套用 `bg-white` 與深色背景。DOM 標籤存在不代表文字可見。
- 只有名稱、零照片、空售價／說明／地點、未勾公開同意，也能建立後台 `Listing DRAFT`，在「我的商品 → 草稿」查看；未驗證帳號仍可儲存。公開地圖／匿名商品頁／其他帳號不可看到草稿。
- 填了選填欄位時需驗證格式；零元贈送、品牌、新舊、分類、交付方式、議價、台灣失效日期、最多八張自有手動照片皆傳原生共用 API。精確座標在傳輸／安全紀錄前轉為約兩公里網格。
- 私人照片上傳保留 `MANUAL_PHOTO` 用途與原照片回執；未知結果先查核，重選僅可重試同一檔案。取消勾選不刪除照片。
- 草稿使用獨立、加密、帳號／API 範圍的 v2 DRAFT 紀錄；v1 公開刊登紀錄仍拒絕 `publish:false`。原 ID、完整內容與雜湊不可換成新的公開操作。
- 中斷後重開只 GET 原回執；404 不代表可自動重送。明確重試沿用原內容／ID；安全取消只取消未完成操作，已建立的商品／照片不刪除。
- 已確認結果仍須讀取後清理完全相符的本機紀錄；CAS 失敗、保存不可用、帳號切換、外人回執皆阻擋新增與跨帳號讀取。公開按鈕維持說明、售價、照片、地點、交付與公開同意的完整驗證。
- 自動化：`manualListing.test.ts`、`ManualListingPage.test.tsx`、共用 Web／Server 草稿雜湊 fixtures、真 HTTP／獨立 PostgreSQL 的 `listingCreation.integration.ts`。正式 APP 的 MyListings 沒有既有 DRAFT 發布按鈕，不因舊 API 存在而新增該流程。

> **版本**: v1.0  
> **日期**: 2026-01-01  
> **目的**: 進版前驗證系統穩定性

---

## 📋 測試概覽

| 類別 | 測試數量 | 預估時間 |
|------|----------|----------|
| **Quick Smoke Test** | 5 項 | 2 分鐘 |
| **Core Functionality** | 15 項 | 10 分鐘 |
| **Full Regression** | 30+ 項 | 30 分鐘 |

---

## 🚀 Quick Smoke Test (進版前必測)

每次部署前**必須**通過以下 5 項測試：

### 1. 應用程式啟動
```bash
# 前端建置
cd client && npm run build

# 後端啟動
cd server && npm run dev
```
✅ **Pass Criteria**: 無錯誤輸出，服務正常啟動

### 2. 登入流程
- [ ] 開啟首頁 → 點擊登入
- [ ] 輸入測試帳號 → 成功登入
- [ ] Header 顯示使用者名稱/頭像

### 3. 願望清單顯示
- [ ] 登入後能看到願望清單列表
- [ ] 點擊願望清單可進入詳細頁

### 4. 新增願望 (AI 功能)
- [ ] 點擊 "+" 按鈕
- [ ] 使用 Smart Input 輸入商品名稱
- [ ] AI 正確回傳商品資訊

### 5. 基本 API 健康檢查
```bash
curl https://[YOUR_RAILWAY_URL]/api/health
```
✅ **Pass Criteria**: 回傳 200 OK

---

## 🔧 Unit Tests (自動化)

### 執行指令
```bash
cd client
npm run test
```

### 現有測試
| 檔案 | 說明 |
|------|------|
| `client/src/App.test.tsx` | App 元件 Smoke Test |

### 待新增測試
- [ ] `auth.test.ts` - 登入/註冊邏輯
- [ ] `wishlist.test.ts` - 願望清單 CRUD
- [ ] `ai.test.ts` - AI 辨識結果解析

---

## 🧪 Core Functionality Tests

### A. 認證模組 (Auth)

| ID | 測試項目 | 步驟 | 預期結果 |
|----|----------|------|----------|
| A1 | 註冊新帳號 | 填寫手機+密碼 → 送出 | 成功建立帳號並登入 |
| A2 | 登入 | 輸入正確帳密 | 成功登入，跳轉首頁 |
| A3 | 登入失敗 | 輸入錯誤密碼 | 顯示錯誤訊息 |
| A4 | 登出 | 設定頁 → 登出 | 清除 session，跳轉登入頁 |
| A5 | 忘記密碼 | 輸入手機 → OTP → 新密碼 | 密碼重設成功 |

### B. 願望清單模組 (Wishlist)

| ID | 測試項目 | 步驟 | 預期結果 |
|----|----------|------|----------|
| B1 | 新增願望清單 | Dashboard → 新增 | 新清單出現 |
| B2 | 編輯清單名稱 | 點擊編輯 → 修改 → 儲存 | 名稱更新 |
| B3 | 刪除清單 | 長按/右鍵 → 刪除 → 確認 | 清單消失 |
| B4 | 新增願望項目 | + → 輸入資訊 → 儲存 | 項目出現在清單中 |
| B5 | 刪除願望項目 | 滑動/點擊刪除 | 項目消失 |
| B6 | 編輯願望項目 | 點擊項目 → 修改 → 儲存 | 資訊更新 |

### C. AI 功能模組

| ID | 測試項目 | 步驟 | 預期結果 |
|----|----------|------|----------|
| C1 | 圖片辨識 | 上傳商品截圖 | AI 回傳名稱/價格/連結 |
| C2 | Smart Input | 輸入 "Apple AirPods" | AI 搜尋並回傳商品資訊 |
| C3 | 貼上連結 | 貼上商品 URL | 自動擷取商品資訊 |

### D. 社群功能模組 (Social)

| ID | 測試項目 | 步驟 | 預期結果 |
|----|----------|------|----------|
| D1 | 搜尋使用者 | 輸入名稱 → 搜尋 | 顯示符合的使用者 |
| D2 | 追蹤使用者 | 點擊追蹤按鈕 | 按鈕變為已追蹤 |
| D3 | 取消追蹤 | 點擊已追蹤 → 取消 | 按鈕變回追蹤 |
| D4 | 查看追蹤者清單 | Social 頁 → 追蹤者 | 顯示追蹤者列表 |
| D5 | 查看朋友願望清單 | 點擊朋友 → 願望清單 | 顯示公開清單 |

### E. 設定模組 (Settings)

| ID | 測試項目 | 步驟 | 預期結果 |
|----|----------|------|----------|
| E1 | 更換頭像 | 上傳新圖片 | 頭像更新 |
| E2 | 修改密碼 | 舊密碼 → 新密碼 → 確認 | 密碼更新成功 |
| E3 | 語言切換 | 選擇不同語言 | UI 語言切換 |

---

## 🌐 API Regression Tests

### 執行指令（如有）
```bash
cd server
npm run test
```

### API Endpoints 檢查清單

| 路由 | Method | Endpoint | 測試項目 |
|------|--------|----------|----------|
| Auth | POST | `/api/auth/register` | 註冊 |
| Auth | POST | `/api/auth/login` | 登入 |
| Wishlist | GET | `/api/wishlists` | 取得清單 |
| Wishlist | POST | `/api/wishlists` | 新增清單 |
| Item | POST | `/api/items` | 新增項目 |
| AI | POST | `/api/ai/analyze` | 圖片分析 |
| Social | GET | `/api/social/search` | 搜尋使用者 |
| Social | POST | `/api/social/follow` | 追蹤 |
| User | GET | `/api/user/profile` | 取得個人資料 |
| Payment | POST | `/api/payment/subscribe` | 訂閱 |

---

### F. Bug Regression Tests (已修復問題驗證)

| ID | 測試項目 | 觸發條件/步驟 | 預期結果 |
|----|----------|--------------|----------|
| F1 | `Shopee Soft Block` 處理 | 輸入 Shopee 連結 (觸發 Robot Check) | Server 偵測 "Soft block detected"，自動切換至 AI Fallback |
| F2 | `Smart Search` (Shopee IDs) | URL 為 `shopee.tw/product/123/456` | 系統辨識 ID 並執行 `site:shopee.tw "123" "456"` 搜尋 |
| F3 | `Gemini Grounding` Fallback | Google Custom Search 失敗/無結果 | AI 自動使用內建 `googleSearch` 工具查出正確商品 (如遊戲名稱) |
| F4 | `Resend API` 缺失啟動 | 移除 `.env` 中的 `RESEND_API_KEY` 並啟動 Server | Server 正常啟動不崩潰 (使用 Mock Key) |
| F5 | `Gemini Model` 版本確認 | 執行 AI 分析 | 無 `404 Not Found` 錯誤 (使用 `gemini-1.5-flash-001`) |
| F6 | `TS Error` (GoogleSearch) | 執行 `npm run dev` (Server) | 無 `TS2353` 編譯錯誤 (使用 `@ts-ignore` 或正確型別) |
| F7 | `Social Follow` | 點擊追蹤使用者 | API 回傳 200 OK (非 500)，資料庫新增關聯 |
| F8 | `AI Image Double Fallback` | 網址無法直接抓圖時 (如 Shopee ID) | 觸發 "Secondary Image Search"，確保顯示有效圖片非破圖(X) |
| F9 | `Static File Serving` | 前端 (5173) 讀取後端 (8000) 圖片 | 圖片正常顯示，無 403 Forbidden 或 CORP 錯誤 (Helmet Config Correct) |
| F10 | `E-commerce Crawler Resilience` | 測試 Momo, PChome, Yahoo, Books 爬蟲 | 全數通過 (Status 200, Content Loaded)，無阻擋 |
| F11 | `Google CSE ID 設定` | 執行 `searchGoogleWeb("momo購物網")` | 返回 `totalResults > 0`，非 0 結果 (確保 CSE 設定為搜尋整個網路) |
| F12 | `Momo 商品名稱解析` | 添加 Momo URL `i_code=14244558` | 商品名顯示完整名稱（如 Nintendo Switch），非「待確認商品」|
| F13 | `Proactive Smart Search` | 使用 Momo/PChome/Shopee URL | 系統執行 Google CSE 搜尋後再傳給 AI，有 `Got search context` log |
| F14 | `Learn More 滾動` | 首頁點擊 "了解更多" 按鈕 | 頁面平滑滾動到 Feature Preview 區域 |
| F15 | `i18n 首頁標題` | 變更瀏覽器語系為 en-US | 首頁標題顯示 "Organize your desires." 而非中文 |
| F16 | `i18n Feature Cards` | 使用 zh-TW 語系 | 4 張功能卡片標題與描述顯示中文 |
| F17 | `Locale Detection` | 檢查 `navigator.language` | 系統正確偵測並切換語系 (zh/en) |


---

## 📱 Cross-Platform Tests (PWA)

| 平台 | 測試項目 |
|------|----------|
| **Desktop (Chrome)** | 安裝 PWA、離線功能 |
| **Android (Chrome)** | 加到主畫面、推播通知 |
| **iOS (Safari)** | 加到主畫面、全螢幕模式 |

---

## 🚨 進版前 Checklist

```
[ ] 1. 執行 Quick Smoke Test (5 項全過)
[ ] 2. 執行 Unit Tests: `cd client && npm run test`
[ ] 3. 建置成功: `cd client && npm run build`
[ ] 4. 更新版本號: `client/package.json`
[ ] 5. Git commit & push
[ ] 6. 到 Railway 確認部署成功
[ ] 7. 在 Production 執行 Smoke Test
```

---

## 📊 測試報告模板

```markdown
# Regression Test Report
- **日期**: YYYY-MM-DD
- **版本**: v0.0.XX
- **測試者**: [Name]

## 測試結果
| 類別 | 通過 | 失敗 | 略過 |
|------|------|------|------|
| Quick Smoke | X/5 | X/5 | X/5 |
| Unit Tests | X/X | X/X | X/X |
| Core | X/15 | X/15 | X/15 |

## 失敗項目
| ID | 問題描述 | 嚴重程度 |
|----|----------|----------|
| XX | [描述] | High/Medium/Low |

## 結論
[ ] ✅ 可以部署
[ ] ⚠️ 有問題需修復
[ ] ❌ 不可部署
```


## 2026-10-02 來源線索限定發布
來源線索與商品/結帳分離，公開網址 `/source-leads?id=<UUID>`。座標指向公開公共地點，不代表現貨所在地；原始日期須近兩月且來源核對在48小時內。私有證據與聯絡路由不進公开 DTO。询问先保存，再逐次明確同意；無已核原賣家路由維持 WAITING_ROUTE，撤回不宣稱已送。
回滾：關閉 SOURCE_LEADS_PUBLIC_ENABLED 或回退應用版本，保留新增兩表與收件歷史；不刪除正式資料。既有外部商品公開開關維持關閉。手機舊版需另更新新圖層，網頁可獨立查看。


### Source contact original-operation recovery — v593

The original Explore → source detail → Chat flow encrypts the complete ASK/CONSENT body, original UUID and room in the existing account/API-scoped browser vault before posting. Withdrawal uses a separate immutable slot. Reopening and Refresh read the original owned inquiry and exact private action receipt; they never post. Explicit Retry original operation resends only the persisted body. Old session markers migrate as receipt-only identities; corrupt or unreadable storage blocks writes, retains owned history where readable, and offers explicit restoration. No plaintext fallback, access token or seller contact details are saved in this journal.

GET /source-leads/:id/inquiry/:roomId/actions/:requestId returns only the authenticated buyer’s exact operation and public inquiry projection, with private no-store caching. Unknown operations return null without allocation; mismatched ownership, room, lead or query parameters return 404. Read receipts remain available after withdrawal or rollout disablement. HTTP errors, absent/mismatched receipts, timeout or cleanup failure retain the original journal. CAS cleanup cannot erase another tab’s newer operation. Terminal confirmed cancellation fences late questions on the same owned room and resolves them as stopped, never accepted; CANCEL_REQUESTED and delivery review remain unresolved forwarding states. Reads and local-storage waits are bounded by 30 seconds, abort on departure, and respect the shared cooldown without automatic retry. All source contact/recovery controls follow Chinese/English and retain original product/question content.

Regression coverage includes unknown committed/uncommitted sends, reload and exact replay, later 401/429/409, encrypted scope isolation and erasure, corrupt legacy data, save/read/cleanup faults, stale cleanup, late logout responses and an unresponsive local read. Real isolated HTTP tests validate private receipt ownership and unchanged data on reads, including withdrawal and disabled sources. Formal UI/release evidence remains in docs/web-app-parity.md; automated coverage is not proof of native or formal mutation acceptance.

### Source inbox language and explicit read recovery — v596

The source inquiry inbox follows Chinese/English for its heading, loading/error/retry controls and all forwarding/withdrawal states; original item titles and questions remain unchanged. Reserved forwarding, withdrawal requests and delivery review are explicitly unconfirmed states. Reload source conversations and Retry source conversations restart the owned read from the first page without creating or replaying an inquiry. Failed refreshes retain previously verified history. Reads have a 30-second deadline, abort when leaving or changing accounts, reject repeated cursors and ignore departed-account results. Regular chat polling/reload remains independent. Regression checks cover each state, controlled read failure and explicit recovery, retained history, withdrawn-source fallback, malformed pagination, account departure and timeout.

### Web app installation lifecycle — v601

The root application retains a browser installation opportunity across routes. Only an explicit Install Now click invokes the one-use prompt; dismissal, rejected/invalid results and a 30-second timeout consume it and leave manual installation guidance. Pending installation blocks a Settings language reload. A fresh browser opportunity remains usable even if it arrives during an earlier prompt. Accepted means accepted by the browser, not proven installed: only appinstalled reports installation, and standalone display mode or Safari's standalone property identifies the current Web app window. Late outcomes cannot replace a newer installation report or timeout. Nothing is stored, sent to an account API, automatically retried or automatically reloaded by installation.

Desktop-class iPad Safari with touch uses Safari sharing instructions, including Open as Web App where shown; Android and desktop browsers retain menu guidance and ordinary website access when installation is unavailable. Regression checks cover cross-route capture, dismissal, repeated clicks, synchronous failure, rejection, malformed outcome, timeout, newer events, browser-menu installation, late results, standalone changes, Safari standalone and desktop-class iPad detection. Controlled browser events and UI evidence are distinguished from a real OS installation; native Safari/Android installation remains an independent acceptance item.

### Web installation artwork and built manifest — v604

The public manifest uses actual 192px and 512px PNG derivatives of the existing logo instead of declaring the 1024px logo at both sizes. Safari receives an explicit 180px Apple touch icon and app title. The manifest preserves Home start URL and root identity/scope, and uses the same theme color as the page. All three public icons are included in the generated precache; existing private-cache exclusions and installation lifecycle remain unchanged.

The existing postbuild worker gate now checks the actual built manifest, PNG signature/IHDR dimensions, Safari link, matching theme and public precache entries. Regression fixtures reject the old dimension mismatch, HTML fallback, missing/wrong-size Safari image, account/external/queried/traversing paths, native-store diversion, competing manifests and theme mismatch. PNG-header fixtures prove validation only; separately decode the real product files in the browser, read formal manifest/asset URLs after release, and retain independent native OS installation acceptance. Correct metadata and successful browser decoding do not prove installation or explain an absent browser installation prompt without its own diagnostic evidence.


## 來源缺少售價的顯示

來源空價格回歸：用實際 None元形態驗證探索卡片→詳情→來源聊天與地圖標記共用顯示；繁中／英文缺價提示一致，正常0元、固定價、區間、議價原文保持。正式部署後重讀原來源，不寫來源或詢問。此項不代表來源價格、庫存或交易有效性已確認。

## 行銷圖原照片細節保留

成功去背仍需檢查遮罩外的連續原照片邊緣。黑色、亮色電線或分離配件被排除、尺寸不同／無透明度／無法解碼時使用既有完整照片相框，保留全部原照而不重畫商品。完整乾淨遮罩仍可使用去背排版；這項保守檢查不是所有透明／模糊／低對比物件的保真保證。

CI 執行 marketing-compose.test.mjs 的完整遮罩／遺漏配件／壞遮罩與最終 JPEG 原照片區域驗證。另用先前實際漏電線遮罩與同尺寸代理原圖驗證完整照片 fallback，實跑正常四圖／一次免費調整及原回執流程。正式交付需核對 Mac 既有 WishlistMarketing 安裝副本、原 callback／配額／私人儲存不變與安全切換；Railway 版本更新本身不能證明本機 worker 已更新。APP 程式與既有 UI 不改。

## 願望編輯必填名稱與唯讀圖片雙語驗收

在中英文各開啟既有願望編輯，確認必填名稱／唯讀圖片標籤；空白名稱先拒絕且保留輸入，不送 PUT 或建立回執。原照片願望正常五欄編輯回歸及未知回覆只讀查核保持。新增照片願望仍可不填名稱，手動新增仍需名稱。正式版以一筆新的私人合成願望驗空白拒絕、正常保存和重新讀取；不得修改原用戶願望。設定頁三項權益以真實本人 API 對照，購買與订閱保持暫停，不將會員旗標推成商店付款已開通。


## Apple Oct 3 rejection release gate

Use isolated PostgreSQL appleReviewRemediation.integration.ts to verify owner-only manual map permission, denial, expiry, stale-version rejection, no renewal on reads/extension, and human-report persistence/receipt ownership even if notification fails. Native regression must verify declining map display permits publishing and expired/cached consent never produces a map pin. Validate both buyer and seller reporting, report retry identity, and blocking stops new messages.

Before submitting the selected new binary, record the exact physical iPhone/iPad build showing terms before login/register, a received report and blocking; include the accessible video reference or completed matching App Review attachment in App Review notes. Fresh native checks must also cover the existing chat, meetup, wishes, account deletion and scene lifecycle. Build 12, internal-only build 13, simulator footage and unchanged-binary evidence cannot close this rejection.

## Notification settings language regression

Check Chinese and English guest return paths, inactive service explanations, opt-in/out, exact receipt recovery after a lost acknowledgement, stale profile conflicts, malformed-profile read recovery and two-step stop/keep controls. Reopening must only GET the original receipt; translated controls must preserve the same operation, ownership and busy locks. Verify English on the deployed notification page without sending email or requesting push permission.

## Homepage empty overview regression

Check a genuine complete zero-match read keeps the baseline map without item markers and offers Explore in both languages. Pending or failed wish reads and incomplete match reads must not claim zero results. Induce actual isolated HTTP503 for each read, then use the original explicit refresh and verify successful recovery. Panning the overview must not search or request location. Keep positive item framing/navigation, original APP and all32 parity rows. Separately inspect the real production desktop/mobile empty state; historical visual scores are not new-version acceptance.

## Retained source exploration and public-map recovery

Verify Chinese/English source cards, map/list and detail controls, photo completeness, loaded/failed counts, original order and both source/contact links. Preserve literal source text containing braces and replacement characters, source date/price facts, approved county illustrations and raw independent route reasons. Language or selection changes must not send a request. Imported-complete never means all images loaded.

Verify complete strict public pagination, repeated-cursor and malformed-response rejection, actual transport503 followed by the explicit Reload sources button, paused30-second polling/foreground reads, and Retry-After expiry without automatic recovery. Requests omit credentials and reject writes, use no-store, have one30-second read deadline and abort on departure. A read failure must not claim zero results or remain indefinitely loading. Keep original contact consent/recovery, all32 parity rows, APP and real payment rollout. Check actual deployed UI separately from local injected transport failures; retain new-version Home/Settings visual gates.

### Account read budget isolation — 2026-10-04

- Saturate public data locally and verify authenticated /users/me GET still succeeds; forged credentials remain401 and mutations retain the original data limits. Both verified-user reads and pre-authentication attempts retain500/15min caps, with429 and Retry-After. Existing login/security/write limiters stay active.
- Public and account frontend cooldowns do not block each other. Waiting never replays an operation; account fallback retains last confirmed identity and an explicit recheck. No production saturation tests, sign-outs or secret logging.
## 我的商品狀態核對

我的商品：核對DRAFT／PENDING_CONFIRMATION同分頁不同狀態、日期失效ACTIVE／RESERVED與EXPIRED不同標籤、六分頁完整50→100→107、失效延長的原回執與重新讀取／重开恢復；保留未驗項，APP不改。


## 商品衝突與另一分頁草稿

保留原操作修改時，先比較不同的已保存本機草稿；可保留兩份或明確取代剛才核對的草稿。加密儲存以同一交易核對兩份原紀錄、保存以最新版本編輯的草稿並清理原操作。任一紀錄再次變動、儲存失敗或帳號已清除時全部停止，既有紀錄保持。這一步不更新後台商品；之後仍須明確儲存。編輯器只接受這份已保存草稿的完整識別與版本，不在開啟時另寫一份或改用不同草稿。APP、後台契約與所有欄位保持。

## 地圖顯示到刊登結束、改地點與地點連動（2026-12-04，Web 2.0.874）

- 伺服器：appleReviewRemediation.integration.ts 驗證 untilListingEnd 只在明確同意時生效、延長刊登一起延長、一小時舊請求不會變長、售出清除地圖同意、改地點只有同一次編輯 mapDisplay:true 才繼續顯示；listingMapConsent.test.ts 釘住舊版 App 的請求雜湊；placeLookup.test.ts 驗證去門牌、合併同鍵請求、佇列滿立即回應。
- App（iOS 模擬器）：我的商品 → 在地圖顯示 → 顯示到刊登結束（M/D）；編輯改地點，勾選預設不勾、不勾存檔後不在地圖顯示、勾選後顯示到刊登結束；延長刊登對話框寫「地圖顯示會一起延長」；刊登好物的地點元件（大頭針在地圖中央、移動地圖選位置、點地圖放針、縣市行政區選單、路名搜尋）。
- 網站（375／1280 寬）：同上；搜尋結果清單、拖曳大頭針、手動刊登第 2 步的同意文字；地圖控制項不蓋住底部固定按鈕；無橫向捲動。
- 走查紀錄：QA/map-location-20261204/（本機伺服器＋隔離測試庫，只用本機合成帳號）。
