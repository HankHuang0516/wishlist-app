## Saving and sharing products; sharing a wish — 2.0.856

A product's own page or dialog offers the same two things everywhere (`ProductSaveShare.tsx`): 加入願望清單 (the labeled form of `ProductWishButton`, with its result shown beside it by `ProductWishStatus`) and 分享商品. It is on a listing's page, in Explore's product dialog, in the home page's product dialog, and on the new page for a public-source or partner product, `/products/:kind/:id` (`PublicProductPage.tsx`), which anyone can open. A share is a line of text and, on the next line, the address of that page; the words come from `mobile/shared/shareText.ts`, which the APP uses too, so both say the same thing. `lib/useShareText.ts` uses the device's share sheet, then the clipboard, then shows the text to copy by hand.

我的願望 shares one wish at a time (`WishShareDialog.tsx`): the owner sees the text and address before anything is sent. The address, `/shared-wishes/<token>` (`SharedWishPage.tsx`), is made by the server (`server/src/lib/wishShare.ts`) and given to the owner alone; it shows the wish's name and budget to whoever opens it, signed in or not, and nothing else. The server writes each shared page's own title, description and picture into the first HTML for link previews (`server/src/routes/sharePageRoutes.ts`). Analytics sees only `/products/item` and `/shared-wishes/item`.

## Sign-in and account pages — 2.0.855

Sign-in, registration, forgot password, resend verification, reset password and email verification share one layout (`AuthLayout.tsx`): a card with the title, the form and only the links that follow from that step, and the privacy policy and terms as one line of small print. The sign-in page lists no recovery links of its own; resending a verification email is offered only after a sign-in is rejected as unverified (inline for an email sign-in, a link to the resend page for a phone sign-in). "I have a verification link" lives on the resend page, the registration confirmation and that rejection; "I have a reset link" lives on the forgot-password page. No route or endpoint was removed.

The Weesh → Wishlist.ai notice is a single closed line under the sign-in and registration forms. It carries a marker until this browser, or this visit, has acknowledged it, and stays reopenable afterwards. Its text, its three-field browser record, the read-back check and the visit-only continuation are unchanged; acknowledging still does not create an account, import data or accept terms. The header no longer links to sign-in from the sign-in page itself. Native APP and backend are unchanged.

## Explore query evidence — 2.0.733

Existing Explore reads retain only same-query conditions, HTTP status, pages, public IDs, terminal status, filtering and cap evidence. Read-only Query evidence and JSON export add no requests. Disabled,404 fallback, skipped, failed, cancelled and incomplete reads never establish a complete successful zero. Source refresh cycles and non-atomic pagination are disclosed. Qualified stock remains unknown. No tokens, headers, response text, account data, new endpoint or permission changes. Preserve concurrent My reports restoration PR165; native and icon artwork remain unchanged.

## Visible marketing-image disclosure — 2.0.729

Public item pages and Explore seller previews/details show a bilingual caption below AI_MARKETING media. Known metadata determines the caption; original photos are not labelled AI. Image URLs, sequence, item fields, permissions, native source and payment behavior remain unchanged. This display improvement does not certify provider image quality or all32 parity.

## Product-share photo truth — 2.0.726

Share metadata without media retains the actual title, price and current-version link. It omits image metadata rather than label website artwork as a product photo. A real seller photo remains preferred over selected marketing art; selected AI-only art is described as marketing imagery. The detail page also labels selected AI art honestly in Chinese and English. Public DTO validation and publication requirements remain unchanged: incomplete pagination-only fixtures are rejected by the detail page. No listing permissions, source photos, native APP2.0.12 or payment availability change. Actual third-party display and cache refresh remain independently verifiable.

## Original-platform subscription guidance — 2.0.723

Settings → Premium subscription now exposes bilingual Apple and Google Play official instructions. Users select the original billing platform and account; the Web app does not infer a billing provider from browser or membership state. Help links are available when benefit reads fail and carry no account values. Purchases remain paused and benefit reads use the existing backend.

## Login destination after session expiry — 2.0.720

When an old session expires while the browser is already on login, the provider preserves the validated original `next` destination. Ordinary protected-route expiry and intentional sign-out keep their existing behavior. The existing return whitelist still rejects external URLs, recursive login destinations and malformed room IDs. Pending encrypted operation records, native APP and backend code remain unchanged.

## Wishlist capacity before a new operation — 2.0.717

The management detail uses the server total, including unloaded wishes. A full list disables starting a new wish and explains the count in Chinese and English, while existing edits and original receipt checks remain usable. A fresh total below the limit reopens creation. Known-full guards stop new draft saves and fresh photo uploads before creating a journal; original photo and creation recovery retain their existing behavior. The server remains authoritative for concurrent writers and unknown responses keep their original encrypted records. A retained photo has a dedicated recovery entry at capacity; it never bypasses the create guard. An unresolved operation takes precedence over editable-capacity guidance. Native APP and backend code are unchanged.

## Meetup summary synchronization — 2.0.714

Validated appointment reads, action responses and original receipt recovery in the meetup dialog immediately update the containing chat summary. An earlier in-flight summary read cannot overwrite that result. Unknown responses never imply agreement, and the original pending operation stays intact until its receipt is acknowledged. This shares already verified state without adding requests or writes; chat text, account boundaries and native APP source are preserved.

## Settings drafts when switching accounts — 2.0.711

The profile hook now independently guards owner changes; the existing SettingsSession owner/token key is preserved. An in-place hook account change or sign-out immediately hides the previous owner's profile and clears that view's unsent private fields, saved indicator, cleanup acknowledgement and busy state. Held old-account callbacks cannot edit, save or replace the new profile. Existing encrypted owner/API-scoped recovery records remain intact; returning to the original account performs the original GET-only receipt recovery. Same-owner token refresh and safe rereads retain unsent drafts. APP and backend contracts are unchanged.

## Original wish update recovery — 2.0.708

List edits and privacy changes, wish edits, hidden/completed toggles and deletions preserve the exact target and original fields in the existing encrypted account/API-scoped journal before a write. Reopening performs GET-only reads and keeps new writes paused. This legacy API has no historical update receipt: current matching fields or unavailable data cannot prove the original operation succeeded. Explicitly acknowledging the current read clears only the exact original local record, without another PUT or DELETE. A strict successful response followed by cleanup failure offers cleanup only; failed post-success reads remain labelled as reads. Unavailable/corrupt storage and changed records fail closed; late old-account results are ignored. Native APP and update endpoints remain unchanged.

## Product notice for the current Web visit — 2.0.705

After an unconfirmed browser-storage write, "Continue for this visit without remembering" keeps the notice collapsed while moving between login and registration in the same open application. The acknowledgement lives only in the App root and is scoped to the validated notice revision and API service. Reloading starts a new visit and rechecks the original browser record. A different service reopens its own notice. Confirmation never submits either form, accepts terms or stores account data; pending form requests disable both notice buttons.

## Manual product map permission — 2026-10-03

Publishing works with map permission declined. New web publications opt into a one-hour map check-in only when explicitly checked; legacy immutable journals keep their original hashes. Owner-only manual check-in and stop controls use the current listing version, with explicit confirmation and read-only reload after an unknown reply. Reads, normal edits and extensions never renew map display. Shared public maps omit declined, legacy and expired cached pins; the backend serves current results with no-store caching. This is an approximate product location, not a user's live position.

# React + TypeScript + Vite

## Complete account deletion impact

The read-only deletion preview shows all 23 categories from the original APP 2.0.12, including shared rooms, counterpart-retained messages, meetups, detached purchase links and reports. Counts are independent and can overlap; a preview does not perform deletion. Explicit refresh uses only the authenticated impact GET, with a bounded wait, shared read cooldown and cancelled old-account requests. A failed or malformed refresh retains the previous snapshot with an unverified notice and disables deletion until a valid new preview arrives. Current-password and confirmation input stay in memory. Refresh never creates a deletion journal or sends DELETE; existing permanent-erasure confirmation and recovery remain in place.

## Account security confirmation

Password updates and revoking device sessions use the existing keyboard-accessible page dialog. Opening the dialog sends no request. It describes the original consequences, permits cancellation and Escape, restores focus, and locks other security actions. The validated payload stays in memory only; a session change drops the unsubmitted confirmation. Confirming once preserves the original security endpoint, response checks and read-only session probe after an unknown reply. No automatic replay, password persistence, APP or backend changes are introduced.

Source inquiry history carries an explicit server-derived COUNTY_ILLUSTRATION marker for approved county illustrations. A city-only Taipei context keeps its unknown district; an unmarked or invalid district still fails validation. Mixed source history and the original withdrawn context remain readable, while historical media stays suppressed. Source chat displays a bilingual approximate-location notice and never treats the county pin as a pickup point. Reading and retrying history do not submit inquiries; APP source and existing write/recovery permissions are unchanged.

## Strict public friend wishlist identities

Public friend-wishlist reads use the same positive 32-bit identity rules as friend profiles and follow state. Suffixes, decimal or exponent syntax, leading zeros, whitespace and overflow are rejected before database lookup; malformed IDs cannot silently alias a valid public account. Valid IDs retain the existing authenticated, private/no-store projection, hidden-item filtering and unknown-target empty collection. Original APP, relationship writes and migrations remain unchanged.

Editing a wish validates only the writable name, notes, reference link and budget/currency. Its existing photo URL remains read-only and never passes through new-image admission; API media proxy URLs therefore cannot block a normal edit or trigger recognition again. Blank edited names are rejected even when a photo exists. New photo/URL creation keeps its existing strict admission. The server-confirmed field comparison, uncertain-update recovery and original AI/photo fields stay intact. Verify a real uploaded-photo wish on the deployed build and read the same updated fields in the original APP.

Settings keeps the language heading on one line when the language buttons wrap on narrow screens. The heading does not shrink; the existing button wrapping, touch sizes, saved locale and reload protection remain unchanged. Check the actual production stylesheet at 320px and 390px, with advanced sections expanded, and preserve the desktop layout at 1280px. Layout checks must not edit profile fields, reveal API instructions, toggle contact privacy or submit account actions.

手動刊登的主要按鈕與次要按鈕共用尺寸與形狀，各自只套用一個背景色。桌面與手機驗收須使用實際建置的樣式核對文字可見性；DOM 中有按鈕標籤不足以證明配色正常。

`/sell/manual` 提供與 APP 手動刊登一致的「儲存商品草稿（不公開）」與「確認並公開刊登」。只有名稱也可先儲存為後台商品 DRAFT；其餘欄位／最多八張私人 MANUAL_PHOTO 可先留白。草稿會出現在我的商品，公開入口仍要求完整欄位。這與批次照片的 sellerDraft 是兩種不同資料。加密原操作紀錄與既有建立／照片回執支援重開後只讀查核、明確原內容重試、安全取消及 CAS 清理；不保存精確 GPS，不自動重送或刪除商品／照片。

## Read-only original meetup recovery — 2026-10-03

Pending meetup operations expose a bilingual original-receipt check. It sends one authenticated GET containing the original UUID and normalized request hash, without private terms or a mutation body. The server returns only the requesting participant's matching durable receipt and the current appointment from one read-only snapshot. Unknown, mismatched, unauthorized and archived results retain the journal; an old acknowledged version cannot approve newer terms. Exact local cleanup preserves a competing journal and departure fences reject late results. Reopening retains the explicit check and never replays a write. Existing native APP, appointment write contracts and migrations remain unchanged.

## Bilingual item exploration — 2026-10-03

The Explore search, map/list controls, filters, wish comparison, pagination, item/source details and recovery notices follow the saved Chinese/English preference. Original keywords, brand text, category/condition/delivery values, wish names, product/source content, prices and IDs remain unchanged. Taiwan time and approximate-location disclaimers are retained. Known match reasons retain budget-currency and authenticity limitations; generated keyword text is inserted literally, not treated as a second translation template.

Language rendering and map/list movement do not dispatch searches. Location results only move the original approximate viewport; Search this area remains explicit. Unknown read diagnostics receive bounded copy, failed reads remain distinct from empty results, and existing account/abort, strict identity, cursor and 500-item gates remain. The original optional external-source rollout and source-only destination stay separate from in-app contact/report controls. Native APP and server contracts are unchanged. Tests and actual deployment/browser acceptance are recorded in the parity matrix. The APP external-detail original-image/thumbnail fallback is a separately tracked remaining gap.

## Bilingual private listing reports — 2026-10-03

The item report dialog and original report-history route follow the saved Chinese/English preference, including reasons, review states, local recovery, explicit replay and hash-only safe abandonment. Original item titles, evidence, IDs and immutable request bodies are preserved; dates retain Taiwan time. Display language changes do not dispatch or replace a pending operation. Known messages use a closed dictionary and unknown diagnostics receive bounded recovery copy, without claiming a failed local save persisted a report.

The existing private receipt, storage CAS, account/departure fences and explicit abandonment confirmation remain unchanged. A received report is distinct from item removal and cannot be described as withdrawn by the abandonment flow. Guest history retains the login return path without private reads. No APP, server, permission or migration changes are introduced. Exact CI and production read-only browser acceptance are recorded in the parity matrix; real report submission is not performed as browser QA.

## Public item destinations and versioned previews — 2026-10-03

Public item pages and contact/share controls follow Chinese/English, including bounded loading, unavailable, rate-limit and retry notices. Original titles, descriptions, seller names, areas and share payloads remain unchanged; prices stay in TWD and dates keep Taiwan time. A pending native share accepts one action, and cancellation does not become failure. The subsequently updated report workflow is documented above; its production acceptance is tracked separately.

Public API reads use the existing data cooldown with credentials omitted. They cannot carry Authorization, a write method or a body; expiration of Retry-After does not trigger a read or mutation. The public parser, account/departure fences and current expiry checks remain in force. Server-rendered Open Graph and Twitter URLs carry the current stored item version, matching the native share URL convention without trusting the request's query version. Original seller thumbnails, no-store and exclusion of private/unavailable goods are retained. Native APP, permissions, payment and migrations are unchanged; exact production preview and browser proof are recorded in the parity matrix.

## Website build and data request budgets — 2026-10-03

Published build GET/HEAD resources and all other requests use separate server counters (current numbers and how they were measured: `server/docs/rate-limits.md`; everything that is not a page, a build file or a source thumbnail retains 500/IP/15 minutes). PWA downloads no longer spend account/chat request slots; saturated data reads cannot block the recovery shell. Only actual allowlisted build files qualify, with missing/private/encoded paths and writes still in the original data budget. Route-specific authentication, security, chat and upload limits stay in force. Both counters are process-local, as before;429 and Retry-After remain possible.

## Account recovery and shared request limits — 2026-10-03

Authenticated GET reads under /users/me use an independent in-memory Retry-After cooldown from public browsing, chat and mutations. The server first bounds authentication attempts by IP and verifies the existing live session, then applies a finite per-user read budget; unverified requests cannot borrow it. Expiry alone sends no request; a new explicit recheck is required. Confirmed current401/404 or mismatched identity expires the session, while transport failures keep the last verified identity and original pending operations. Existing abort and account/request generation fences remain in force. Account notices and recheck controls follow Chinese/English with English storage-fault fallback; original names and session/journal data are unchanged.

## Bilingual chat and meetups — 2026-10-02

Chat and meetup controls, statuses, accessibility labels and recovery notices follow the existing Chinese/English preference, with English fallback when locale storage is unavailable. Item titles, contact names, messages, place names, notes, amounts and immutable recovery bodies retain their original content. Only the generated archived-item placeholder is translated. Dates keep explicit Taiwan time in either language; prices remain TWD.

Known recovery messages use a closed dictionary and the original operation/current version notice has a strict template. Unknown diagnostics receive bounded copy. Pre-dispatch message validation now remains visible instead of being immediately erased by a refresh; invalid input creates neither a journal nor a POST. Successful confirmed messages still refresh normally. See the parity record for exact tests, deployment and live browser evidence; native APP and server contracts are unchanged.

## Explicit website updates — 2026-10-02

The generated worker explicitly sets skipWaiting and clientsClaim. In installed vite-plugin-pwa1.2.0, injectRegister:false disables the automatic defaults even when registerType is autoUpdate. Actual production v544 was installed but waiting behind v541; no cache/storage bypass was used. The build now executes its generated worker entry and requires both activation calls without dispatching a synthetic message or closing clients. This prepares the new shell while the existing UI retains explicit reload confirmation and open-form protection.

The UI owns native worker registration with updateViaCache none; existing autoUpdate worker activation stays compatible with older clients, but no virtual module reloads an active form. Settings More features exposes a bilingual update check. The public build version JSON is excluded from precaching, while the version meta in the worker-served index proves which shell is actually ready. Two bounded, credential-free no-store GETs must agree before readiness; malformed/redirected/foreign responses fail closed, legacy markers remain preparing, and the actual Workbox revision query is admitted only for the index.

A prepared update shows a labelled global notice. Reload requires an explicit save-work confirmation and fresh proof. Cancellation, departure, deadlines and a superseding release prevent late reload. Inputs and journals are untouched until the user's deliberate page navigation; unpersisted input is not promised to survive that navigation. Old bundles without this UI must first save work and reopen the website. Automatic first installation never forces a reload. See the canonical parity matrix for actual browser and production upgrade evidence and remaining gates.

The existing native APP, image-cache retirement, authorization, payment and request recovery protocols stay unchanged. This follows the [official autoUpdate behavior](https://vite-pwa-org.netlify.app/guide/auto-update), without importing its automatic page-reload module.

## Retained account transactions and gift claims — 2026-10-02

`/purchase-history` retains both original authenticated reads with independent loading, bounded failure and explicit retry states. A failed read is never an empty history. Each account/token change remounts the private view and aborts old reads; request generations also fence late JSON. Reads use no-store, redirect rejection and a30s deadline, with no browser persistence of history. Chinese/English copy remains available when locale storage fails. Original amounts and currencies retain precision, zero and negative refund values; only actual COMPLETED status gets completed styling. Unknown transaction types/statuses remain labelled without claiming success or adding checkout.

The account endpoint selects display fields only. Gift claims are current `purchasedById` memberships, not durable payment or delivery receipts. Current private/hidden outsider wishes return only ID/time/unavailable, preserving their count without revealing content; the actual owner can still read their own wish. A repeatable-read database snapshot keeps nested privacy decisions consistent. Visible rows omit AI/provider/proxy/private-parent data and respect avatar visibility. The original array routes and personal API-key read capability are retained; neither client query identities nor API keys from another owner grant access. Removed lists or released claims can disappear because no historical ledger is invented. Mobile claim cards no longer force a600px width, and unsafe external links/photos receive no target. Settings API/history entries have a single44px Link target rather than a nested Button.

## Server-admitted mail diagnostics — 2026-10-02

The existing Settings diagnostic is available from More features only after a matching live server capability read. A phone number in the frontend no longer grants admission. The server requires a current user JWT, rejects personal API keys and client role/recipient overrides, rechecks the session and operator policy before sending, and returns only bounded acceptance/refusal/unknown facts. Public feedback and its receipt protocol are unchanged.

Operators must configure `EMAIL_DIAGNOSTICS_ADMIN_USER_IDS` as up to32 comma-separated positive PostgreSQL user IDs, after verifying each intended administrator. Missing, malformed or out-of-range lists deny access. `EMAIL_DIAGNOSTICS_ENABLED` must separately be exactly `true` after trimming; it is unavailable by default. Neither value belongs in a frontend bundle. Deployment preflight must establish the intended admission from the current server account data, without inferring authority from client phone or role claims. Enabling this feature does not authorize the agent to send real email.

The retained endpoint accepts no recipient, subject or content overrides and sends the original fixed diagnostic only. Its one-per-user-per-minute limiter and in-flight guard are process-local, not a cross-replica idempotency receipt. An8s provider deadline leaves unresolved calls guarded until they settle. A bounded provider ID plus strict success is required for ACCEPTED; provider ID/log/error/stack/recipient never appear in the response, and acceptance is not inbox delivery.

Web dispatch first saves an immutable API/owner-scoped AES-GCM local marker containing only a random local ID and timestamp. Fresh capability and exact journal checks precede POST. Unknown results reopen locally without resending; the marker is explicitly not server mail history. The user must check the mail service before clearing an unknown reminder, and this cannot cancel an in-flight request. A verified reply with failed cleanup remains cleanup-only; newer journals must be reread. Account/departure generations and synchronous gates fence late/duplicate work, and Settings language reload is blocked while dispatch/cleanup is busy. Chinese/English notices hide raw diagnostics; no token or mail content is stored. Native APP and migrations remain unchanged.

## Partnership landing and shared touch targets — 2026-10-02

The retained partnership landing page supports Chinese and English, including the title, named principles region, five required item fields and existing inquiry routes. Permission, auction-price, withdrawal and no-password boundaries keep their original meaning. Field translations are resolved when rendered, so reopening after a language change does not retain a module-level translation. Locale storage faults fall back to English.

Only Layout's header and footer controls gain 44px minimum touch targets; the shared Button defaults stay unchanged. Browser acceptance uses a synthetic owner and real compiled GET handlers in a new isolated PostgreSQL database with writes and external mail disabled. Mobile and desktop geometry, footer/help behavior and one labelled Settings link are recorded separately from whole-page visual similarity. The larger footer changes page height; historical 90/90 scores are not a fresh approval of this version. Full parity and production acceptance remain pending.

## Durable partnership inquiries — 2026-10-02

The retained public partner form saves original input, ID, canonical hash and language in an API-isolated AES-GCM journal before POST. Receipt identity is strict; reopening only GETs, explicit retry uses the same body, storage/unknown results preserve text, and confirmed cleanup failures retry only cleanup. Synchronous gates and departure generations protect duplicate/late operations, while newer journals must be reread. Chinese/English controls preserve original input and the non-authorization notice. Optional active count distinguishes0/null; new forms never restore cleared consent. Shared header/footer touch targets and the partner landing page still need separate review.

34 new Web cases pass (focused64); full gates pass Web1523/build, HTTP577, Server913 plus3 skips, Native852/typecheck/Expo,44 migrations/schema/cleanup. Direct real-server parser comparison is enabled by an equivalent explicit error-field declaration. Chrome390×844 with compiled handlers proves synthetic original POST commit→QA502→reload GET-only same receipt, one record and one stub mail attempt, FAILED notice and encrypted cleanup→blank Chinese form. No external mail, APP or migration change; production/full parity remain pending.

## Encrypted original deletion recovery — 2026-10-02

The original deletion journal now lives in a purpose-specific AES-GCM IndexedDB vault with immutable transactional publication and exact cleanup CAS. This separate vault retains the original session through owner-data cleanup until receipt verification and final recovery cleanup. Ordinary feature journals still never store tokens. Legacy plaintext migrates only after strict parsing, encrypted round-trip and an exact original-record check; conflicts and storage faults preserve evidence and block new deletion. Initial safe reading gates form/network; explicit rereading restores a competing winner. Password and typed confirmation never persist. Old already-running PWA bundles cannot join the new IndexedDB CAS and need separate upgrade acceptance; no hardware or XSS protection claim.

Batch45 adds24 Web cases; focused78 and full isolated gates pass Web1489/build, HTTP562, Server913 plus3 skips, Native852/typecheck/Expo and44 migrations/schema/cleanup. Chrome proves legacy migration, two-tab same original GET404, terminal-fixture abandonment then original GET200 and final encrypted cleanup; all14 API calls GET, credentials blank, no browser DELETE or external calls. Six original desktop images and two corrected measured390×844 product images are kept with honest labels. APP/backend unchanged; production/full parity remains pending.

## Account deletion session boundaries — 2026-10-02

Deletion preview, original receipt and cleanup controls support Chinese/English. English typed confirmation uses DELETE ACCOUNT; the server wire confirmation and original operation journal remain unchanged. User/token session boundaries and departure generations stop late proof dispatch and prevent late results from entering another account. Errors are bounded, busy credential fields lock and the synchronous gate prevents duplicate confirmation. Existing journals are checked before publication and compared exactly before finish; this localStorage check is not an atomic cross-tab lock, and deletion storage/concurrency remain under audit.

Batch44 adds14 Web cases. Full isolated checks pass Web1465, HTTP562, Server913 plus3 skipped and Native852/typecheck/Expo with44 migrations/schema/cleanup; final presentation refinements pass another full Web test/build. Chrome390×844 proves real own read-only impact with blank46px credentials, unknown original GET404 after reload and real ABANDONED GET200, all11 API calls GET. No browser permanent deletion or credential entry; APP/backend unchanged, complete production acceptance remains pending.

## Feedback recovery and support — 2026-10-02

Feedback saves an encrypted original operation before dispatch, validates the exact server receipt and reopens with GET only. Anonymous feedback has its own API scope; signed-in feedback follows owner isolation and confirmed scope erasure. Explicit retry retains the original body, UUID, hash and language. Storage faults stop dispatch; verified cleanup retries never resend, and a newer tab journal must be reread before use. Saved feedback is distinct from mail acceptance or inbox delivery.

Support and feedback use Chinese/English labels. Terms/Privacy keep their original wording with safe locale reads and named 44px back controls. Batch43 adds40 Web and15 real HTTP cases; final isolated gate passes Web1451, HTTP562, Server913 plus3 skips and Native852/typecheck/Expo, 44 migrations/schema/cleanup. Chrome390×844 proves one POST commit-then502, reload GET-only receipt and one stubbed notification attempt. No APP change or external mail; production/full parity remain pending. See docs/web-app-parity.md.

## Settings language and reload safety — 2026-10-02

Settings profile, privacy, recovery, avatar, benefits and account security now follow Chinese/English preferences while preserving user text and original operation identities. Language storage failures remain usable; synchronous gates and unsent drafts prevent reload before safe persistence. Unknown operations already covered by the original journal may switch language and reopen with receipt GET only. Unexpected pre-persist failures freeze autosave without exposing implementation details. Desktop/Android/iOS installation help has readable translations and an explicit browser fallback.

Batch42 adds17 Web cases and passes the final isolated gate: Web88 files/1,411 tests and build, Server913 plus3 skipped, actual HTTP547, Native852/typecheck/Expo, 44 migrations/schema consistency and required cleanup0. Chrome390×844 verified lost profile reply → language switch → original APPLIEDv1 GET-only recovery, one profile POST, unsent invalid-draft protection and one synthetic local avatar upload/reload. The avatar provider was stubbed and storage isolated; real Flickr durability, other feature/policy translations, PWA and production acceptance remain pending. See `docs/web-app-parity.md` for exact evidence and QA fixture corrections. APP and backend source were unchanged.

## Owner management parity verification — 2026-10-02

`MyListingsPage` loads owned inventory in pages of 50 and labels partial status counts as loaded counts. Repeated/cyclic cursors are rejected, successful pages survive a failed continuation, and overlapping rows retain the higher verified version. Lifecycle generations fence superseded page/editor responses. Core management, edit-draft recovery, original-operation comparison, sharing and Taiwan expiry controls support Chinese and English using the saved locale.

The shared six-link navigation, header actions and footer destinations now use the same saved language, with one labelled Settings link in either language. The nested marketing assistant translates controls, image selection/order, deadlines, original-operation details and safe recovery notices. Internal notice comparisons and encrypted journal contents retain their original values; user copy and revision prompts are never translated or interpolated as templates. Shared private thumbnails translate their default label and loading/failure status, preserving explicit caller labels and the trusted bearer/no-store transport. Locale storage failures use English for these controls. Settings content, other feature pages, feedback receipt details and policy/support content still require separate localization acceptance.

Batch41 added 14 meaningful Web cases and passed the full isolated pre-push gate: Web88 files/1,394 tests and build, Server56 files/913 tests plus3 skipped, actual HTTP33 files/547 tests, Native42 files/852 tests, 44 migrations/schema consistency and native QA/erasure cleanup. Chrome390×844 verified one Settings navigation, document375, real local four-image approval commit followed by a synthetic502, reload GET-only original receipt, version4 and cover order2/1/3/4. These images are synthetic local fixtures, not MiniMax/Flickr quality evidence. See `docs/web-app-parity.md`; the PR remains draft and no production deployment was performed.

Validation: 107 synthetic rows in real PostgreSQL and Chrome, English draft reload without POST, committed edit with a lost reply recovered by GET-only receipt verification, and explicitly selected cross-year expiry. Full pre-push: Web1380, HTTP547, Server913 plus3 skipped and Native852; 44 migrations have no schema difference. Exact evidence and remaining gates are in `docs/web-app-parity.md`. Native APP was not changed; production deployment and complete parity remain pending.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) (or [oxc](https://oxc.rs) when used in [rolldown-vite](https://vite.dev/guide/rolldown)) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

## Batch listing local drafts

`ListingComposerDrafts` saves unsent form text and common settings through the account/API scoped encrypted pending store. Mutable forms use serialized compare-and-swap; server operation journals remain immutable. Restore compares the stored backend baseline before permitting a new dispatch. Publication consent and item review reset on reopen; valid coordinates are normalized to the approximate grid before local persistence. A failed write retains the current page text for copying and blocks mutations. Confirmed server results remain confirmed if local rebasing or cleanup fails.

Coverage lives in `listingComposerDraft.test.ts`, `ListingBatchLocalDraft.test.tsx`, and `webPendingStore.test.ts`. These tests exercise reload, incomplete inputs, version comparison, concurrent pages, in-flight edits, storage faults, account isolation and erasure fences. Local storage is browser-specific and is not cross-device synchronization or protection against same-origin script compromise.

## Marketplace date fields

`DateField` keeps the native date input for manual entry and provides a named web calendar for batch expiry and owner extensions. Its month changes through navigation, independently of parent rerenders. Selecting or clearing invokes the original controlled-field handler; extension minimums and backend validation remain in force. Keyboard arrows move by day/week, Tab stays within the dialog, and Escape closes without applying a value. The component and page tests cover cross-year selection, leap days, minimums, focus, lock changes and publication confirmation resets.

## Durable legacy cloning and item detail

The pure item dialog edits the original reference price/currency separately from maximum budget/currency, retaining explicit zero/null and requiring exact backend field acknowledgements. Both copy entries use a fresh owned-list target picker and the source clone endpoint. Unsafe links are omitted; a shopping-search fallback is named as search. Named dialogs retain focus, 44px actions and busy-close protection; restoration failure keeps details read-only.

Clone requests persist an owner/API-scoped minimal journal with a server UUID before dispatch. `GET /items/clone-receipts/:clientRequestId` reads the original result; `POST .../abandon` fences a delayed request without deleting an already created wish. A missing receipt is not proof that creation failed. Reopen never sends another clone, and confirmed results require explicit local cleanup. Item/list deletes require additive identity/deleted acknowledgements; unknown edits/deletes still read only current state and do not claim historical receipts. The backend checks source visibility, target ownership and capacity under locks shared with native creation, preserves original attribution/budget/actual stable processing state and rejects in-flight sources.

Local evidence covers real-handler clone commit-then-502, receipt recovery and stopped delayed POST 410 with no new wish. Browser deletion only opened/cancelled its named confirmation; full legacy creation, source-image provider/erasure durability, production/PWA and native-device checks remain pending. `WishlistDetail.operations.test.tsx` adds 27 field/ACK/recovery/denial/scope/dialog/localization cases.

## Legacy detail contracts

List edits merge the exact itemless legacy acknowledgement with existing children. Gift changes use `/items/:id` and `isPurchased`, independently of AI completion; hides validate `isHidden`. These three actions persist minimal encrypted account/API markers before dispatch, gate duplicates and retain unknown results across reload. Read current state and explicitly acknowledge before clearing; this API supplies no historical receipts. Failed local cleanup never downgrades a confirmed server result. Item edit/delete now use this same gate; clone has its separate historical receipt described below. Legacy URL/photo creation and provider lifecycle validation remain pending.

Public DTOs omit private processing state and capacity, so the UI does not invent them. Mobile detail names and budgets remain readable with named 44px actions; blocked-source screenshot help is preserved without provider diagnostics. `WishlistDetail.test.tsx` and real IndexedDB tests cover exact acknowledgements, reload recovery, scope departure, read/storage/cleanup failures and public DTOs. Browser evidence is isolated DEV/real handlers, not production/PWA/device acceptance.

## Legacy list mutation checks

The original dashboard keeps its card/search/sort and share/gift links. Privacy changes and list deletion persist a minimal encrypted marker in the `legacy-list-operation` account/API scope before dispatch. A unique local ID protects cleanup from a later identical intent; it is never sent to the legacy API and is not a historical receipt. Exact privacy identity/boolean and additive deletion identity/flag acknowledgments are required. Unknown replies retain the marker across reload with no automatic mutation; users read current lists and explicitly acknowledge before clearing it. Current state cannot establish historical success. Confirmed operations with failed local cleanup only retry cleanup. Storage failure blocks dispatch, and account departure prevents late UI updates/cleanup.

Capacity is unknown until a matching fresh own profile is validated, then follows the native list creation bound. Wish edits also compare returned fields with submitted values and clear old success messages when a new editor opens. Browser evidence uses isolated DEV/real handlers, not production/PWA or native-device acceptance; permanent deletion was cancelled in the browser and remains pending final UI submission.

## Account confirmation and recovery

Login confirms `/users/me` matches the login response before admitting the session. Registration requires APP-compatible name, Taiwan phone, email and confirmed 8–72-character password; the web birthday field remains optional. Registration acknowledgement must confirm the expected email and delivery status, and its unverified JWT is not saved as a login.

Verification/reset links load into explicit forms; neither route automatically submits or switches accounts. Users can paste a same-service web link, an APP `weesh` recovery link or a 64-character code; the web extracts the code instead of opening another app. `/resend-verification` provides the existing resend API as a separate web entry. Email requests use a neutral acknowledgement that does not assert account existence or delivery. Recovery requires the full backend acknowledgement; incomplete/5xx/network replies remain unconfirmed and do not replay. A reset only probes an existing session after confirmed revocation; it does not forcibly sign out an unrelated account.

`useAuthRequest` holds a synchronous dispatch gate through login and profile checks, cancels on departure/scope change, and ignores stale responses. Forms do not persist passwords or recovery links. Unknown-result locks are page-local; reopening still requires explicit action, and auth endpoints do not provide historical operation receipts. Tests cover validation, exact acknowledgements, existing-account preservation, duplicate dispatch, late responses, neutral email requests and localized recovery. Local synthetic browser evidence does not prove real email delivery, password-entry browser completion or native/device parity.

## Analytics privacy boundary

`Analytics` sends only allowlisted page categories, login methods and bounded item counts through a private `MessageChannel` to `/analytics-frame.html`. The hidden frame uses `sandbox="allow-scripts"` without same-origin access and `no-referrer`; the Google SDK is loaded only inside that frame. Query strings, fragments, account/listing/wishlist IDs, names, product URLs and arbitrary custom event parameters are excluded. DNT=1 or Global Privacy Control skips the frame. The parent document no longer loads Google or the unused payment SDK globally. Verification/reset query tokens remain available to their original account flows.

Tests execute the actual public bridge, reject extra message fields and wrong sources, and cover provider failure, bounded queues and privacy flags. Browser QA uses an explicitly labeled synthetic SDK to check the real sandbox boundary; it does not prove receipt by Google. Browser/address history, infrastructure logs, existing third-party content, historical analytics, PWA upgrades and opaque-frame analytics compatibility require separate assessment.

## Page loading and recovery

All page imports in `App.tsx` use `createLazyPage`. Router, authentication, navigation and the shared layout stay outside the page boundary. The lazy identity stays stable during healthy rerenders and query changes; only a retry or navigation from a failed page creates a new promise. Import errors and render errors have distinct localized messages, and raw exception details never appear in the fallback. Focus moves to its heading. No automatic reload is attached to `vite:preloadError`.

Some browsers cache a failed module request even after the server recovers. A new React lazy promise cannot clear that browser cache; the explicit reload button obtains a fresh document/module graph. The page does not claim that a retry guarantees recovery. `LazyPage.test.tsx` covers loading, repeated failures, shell preservation, form state, navigation recovery, English and render failure containment; the App smoke test waits for real page content and login navigation. The reduced entry bundle does not reduce the complete PWA precache; offline upgrades and private cache cleanup still need separate validation.

## Legacy wish link, text and photo creation · local validation, not deployed

WishlistDetail retains its original add-link and image entries. A named shared dialog accepts text or public URLs and separate reference-price/budget fields. It saves an encrypted minimal create marker before dispatch, checks exact acknowledgements, and restores by reading the original receipt or explicitly stopping the original identity. Text saves as manual; HTTPS queues recognition; HTTP remains a reference with HTTPS/screenshot alternatives.

Photo creation uses the existing controlled listing-media uploader with explicit MANUAL_PHOTO purpose. Batch helpers keep their strict BATCH_ITEM default. Upload and removal envelopes retain only list identity and content-bound journals in separate account/API scopes; no bytes, filenames or credentials. A private preview precedes wish creation. Unconfirmed work remains locked across reload; no automatic upload/create/removal occurs. Only an owned unused photo can be attached or removed, and confirmed local cleanup never clears a newer photo marker.

Batch38 passed local full gates and final Web1370 / HTTP496, with real local-provider Chrome evidence and migration43. Real external providers, legacy multipart compatibility lifecycle, clone image erasure durability and full production/PWA/device checks remain pending. See docs/web-app-parity.md; APP source is unchanged.

## Managed legacy photo lifecycle

The original multipart/JSON compatibility API now validates bounded fields and images and commits controlled owned media with the wish under the shared native-capacity locks. Its unkeyed response is not a historical receipt. Web creation continues the existing explicit upload/create receipt protocol. Cloning app-managed photos now creates an independently owned physical image before committing the clone, with final source/session/target checks and durable staged-asset cleanup. Third-party product image URLs remain external references; real Flickr and production checks remain pending. Local Chrome proves copied-image readability after source deletion and backend restart, while preserving the original lost-ACK recovery flow. See the latest parity evidence; APP code was not modified.

## AI integration lifecycle and public API contracts

The original copy entry uses get-or-create instructions. A user/API-scoped encrypted marker contains only version, local operation UUID and time. Unknown reopening never dispatches or copies; recovery explicitly GETs current instructions, which are not an original allocation receipt. Strict complete prompt proof, marker checks before and after the request, synchronous gates, account/token lifetime fences and cleanup CAS prevent stale dispatch or clearing newer work. A failed clipboard has an explicit readonly selectable-text alternative; secrets stay in the active view only. Once a clipboard write has begun, departure cannot retract it.

Original API-key rotation and personal-key capability remain; the server serializes and rechecks credentials under the account gate. Public showcase/docs support English/Chinese, preserve the configured URL scheme, join relative paths once and disclose actual paused payment/delivery. Local synthetic browser clipboard is an explicit stub, not OS clipboard proof. Final batch51 isolated gates: Web1616, HTTP615, Server913 plus3 existing skips, Native852; original APP and migrations unchanged. Full production/PWA/provider/visual gates remain in docs/web-app-parity.md.

## PWA image cache retirement

The generated worker imports `public/pwa-cache-policy.js`. Activation and navigation delete the entire legacy catch-all `images` cache without copying responses. A separately named runtime cache permits eight exact same-origin public artwork paths without queries. The policy prunes injected private/external entries, preserves the generated precache and other caches, and never touches journals, sessions or request bodies. Concurrent maintenance shares one promise; rejected or unsuccessful deletion remains an error and retries on the next navigation.

An already-running retired worker may recreate its old cache after cleanup; the next navigation rechecks it, and the current worker never serves it. Activation notification is not proof that asynchronous cleanup finished. Previously decoded images can remain visible in an existing document. This is not atomic erasure, HTTP-cache cleanup or a guarantee that old clients join current journal CAS.

Seven regressions run the actual classic script. Synthetic Chrome upgrades to the real built worker, preserves encrypted pending/vault markers and unsent text, loads public docs/artwork offline and fails fresh private requests. A QA-only inert analytics frame avoids external providers; the deletion marker verifies storage preservation, not a complete deletion receipt. Batch52 full local gates: Web1623/build, HTTP615, Server913 plus3 existing skips, Native852/typecheck/Expo and44 migrations without drift. Installation, production updates, mixed-version journals and whole-site performance still require the canonical parity gates.


## 2026-10-02 來源線索限定發布
來源線索與商品/結帳分離，公開網址 `/source-leads?id=<UUID>`。座標指向公開公共地點，不代表現貨所在地；原始日期須近兩月且來源核對在48小時內。私有證據與聯絡路由不進公开 DTO。询问先保存，再逐次明確同意；無已核原賣家路由維持 WAITING_ROUTE，撤回不宣稱已送。
回滾：關閉 SOURCE_LEADS_PUBLIC_ENABLED 或回退應用版本，保留新增兩表與收件歷史；不刪除正式資料。既有外部商品公開開關維持關閉。手機舊版需另更新新圖層，網頁可獨立查看。
更新入口保留 `public/registerSW.js` 供舊快取 HTML 使用，新的 HTML 不注入此檔；相容入口只準備 worker，不重载或清除資料。SPA 換頁會取消更新確認，核對晚到也不能重載另一功能。

### External detail photo parity (v570)

Fresh external details now load the verified original and thumbnail, promote only after an actual image load, retain a successful thumbnail if the original fails, and explain failure when both fail. Changing the verified photo pair resets the presentation; language changes preserve it. Only fresh detail loads the original; list/map thumbnails and source-only actions remain. Production external-source enablement is unchanged.

### Chat and meetup manual read recovery (v574)

A 401 or 429 pauses inbox, conversation and appointment automatic reads and automatic read acknowledgements. Timers, foreground/online events and cooldown expiry cannot resume them. An explicit successful update on the current page resumes reads; a failed update keeps the pause. A later parallel preview failure cannot be cleared by an earlier successful read, and a limited appointment pauses its parent room. Original message journals, unsent text and private appointment terms remain. APP and backend contracts are unchanged.

### Source search manual recovery (v589)

The source layer in the original Explore page stops automatic updates after any failed or malformed read, retaining its last complete page. Source throttling now uses the existing search wait indicator and disables retries until the shared deadline ends. Waiting never dispatches a request. The explicit bilingual Search again action applies the current keywords and map scope; it does not send an inquiry or change a chat. Each source-page read has a bounded timeout and is cancelled on departure. Five regressions cover actual HTTP 429, cooldown expiry, network failure with retained rows, invalid pagination, and Chinese/English page controls. Native source and backend contracts are unchanged.


### Source contact original-operation recovery — v593

The original Explore → source detail → Chat flow encrypts the complete ASK/CONSENT body, original UUID and room in the existing account/API-scoped browser vault before posting. Withdrawal uses a separate immutable slot. Reopening and Refresh read the original owned inquiry and exact private action receipt; they never post. Explicit Retry original operation resends only the persisted body. Old session markers migrate as receipt-only identities; corrupt or unreadable storage blocks writes, retains owned history where readable, and offers explicit restoration. No plaintext fallback, access token or seller contact details are saved in this journal.

GET /source-leads/:id/inquiry/:roomId/actions/:requestId returns only the authenticated buyer’s exact operation and public inquiry projection, with private no-store caching. Unknown operations return null without allocation; mismatched ownership, room, lead or query parameters return 404. Read receipts remain available after withdrawal or rollout disablement. HTTP errors, absent/mismatched receipts, timeout or cleanup failure retain the original journal. CAS cleanup cannot erase another tab’s newer operation. Terminal confirmed cancellation fences late questions on the same owned room and resolves them as stopped, never accepted; CANCEL_REQUESTED and delivery review remain unresolved forwarding states. Reads and local-storage waits are bounded by 30 seconds, abort on departure, and respect the shared cooldown without automatic retry. All source contact/recovery controls follow Chinese/English and retain original product/question content.

Regression coverage includes unknown committed/uncommitted sends, reload and exact replay, later 401/429/409, encrypted scope isolation and erasure, corrupt legacy data, save/read/cleanup faults, stale cleanup, late logout responses and an unresponsive local read. Real isolated HTTP tests validate private receipt ownership and unchanged data on reads, including withdrawal and disabled sources. Formal UI/release evidence remains in docs/web-app-parity.md; automated coverage is not proof of native or formal mutation acceptance.

## County illustration source leads — 2026-10-03

Web explicitly requests approximate=1 for source list and details. County illustration evidence binds the original source region and an approved fixed county representative, with a visible label that it is not a pickup point. No precise address, distance or navigation is supplied. Source stock remains UNKNOWN and qualification/checkout remain false. Existing concrete public meeting points preserve their evidence gates. Old native clients without this opt-in continue receiving the concrete-public-point sources only; internal32 has not gained the new county layer. No schema migration or permission change is required.


## 來源缺少售價的顯示

來源線索的空售價 sentinel（例如原帖標價 None元）在探索列表、地圖標記、詳情與來源聊天統一顯示「售價待詢問」／Ask about price。保留原始 publicFacts，正常0元、區間、議價及來源提醒照原文顯示；不更改庫存、交易或聯絡路由。

## 願望編輯提示與驗證一致

編輯既有願望顯示「願望名稱（必填）」及「商品圖片網址（唯讀）」，英文分別為 Wish name · required 與 Saved product image URL · read-only；名稱以 aria-required 標示。新增願望仍可在選用照片時留空名稱，仍使用原 AI 圖片輸入說明。這項調整不改儲存驗證、待確認紀錄、照片、AI 結果或後台契約。


### Manual map display recovery — v641

Web check-in/stop uses the existing encrypted owner/API-scoped listing management journal. The immutable MAP receipt binds the original UUID, complete consent body hash, applied version and original deadline. Reload reads only the original receipt and latest listing; a later device change remains separate. Explicit retries reuse the original operation and cannot renew its deadline. Cancellation fences an uncommitted request. Each new check-in requires a keyboard-accessible Chinese/English confirmation. Existing EDIT/STATUS/EXTEND receipt projections retain their exact shape, and native direct map APIs remain available. Local controlled DEV UI evidence is separate from formal deployment evidence.

## Notification settings language and recovery

The notification page follows the saved Chinese/English website language for guest navigation, consent explanations, confirmed values, pending saves, conflicts, cancellation and read retries. Only the original versioned profile operation changes consent. Email delivery and browser push remain unavailable. A stopped operation does not undo saved consent, and this page does not claim to retain an unsent draft.

## Confirmed empty Home map overview

A complete wish/match read with zero matches keeps the existing Taiwan map overview, without fabricated markers, new listing searches or geolocation. Its bilingual notice distinguishes an overview from matching items, and the empty panel provides the original Explore destination. Pending, failed or incomplete zero-result reads retain their recovery notices and do not claim a confirmed empty overview; successful partial item maps stay available. Original wish selection, item routes and account/abort fences are unchanged.

## Bilingual retained source leads and explicit public-map recovery

Explore source cards, detail controls and shared image states follow Chinese/English. The source map also translates its controls and shows actual photo completeness. Original titles, summary, price facts, dates, addresses, alts, image order and contact/source destinations stay unchanged. Only known generated routing reasons are translated; independently recorded reasons remain original evidence. Imported-complete images are distinct from images successfully viewed this visit.

The public map uses the existing credential-free publicApi, no-store and shared Retry-After. Strict source DTOs and cursor checks cover the complete paginated result without a new item-count limit. One read has a30-second deadline and aborts on departure. Failure hides unverified results and pauses polling/foreground refresh until an explicit reload; cooldown expiry alone sends nothing. Valid zero results, pending reads and failures remain distinct. Original APP and backend contracts are unchanged.


## 我的商品狀態核對

我的商品保留原APP狀態區分：待確認歸草稿但顯示原狀態，日期已過的在售／保留商品與EXPIRED區分；六分頁與既有操作 gate 不變。


## 商品衝突與另一分頁草稿

保留原操作修改時，先比較不同的已保存本機草稿；可保留兩份或明確取代剛才核對的草稿。加密儲存以同一交易核對兩份原紀錄、保存以最新版本編輯的草稿並清理原操作。任一紀錄再次變動、儲存失敗或帳號已清除時全部停止，既有紀錄保持。這一步不更新後台商品；之後仍須明確儲存。編輯器只接受這份已保存草稿的完整識別與版本，不在開啟時另寫一份或改用不同草稿。APP、後台契約與所有欄位保持。
## Bilingual consignment search — 2026-10-11

The existing archived consignment search follows the saved Chinese/English preference, including failure, empty, incomplete, same-name separation and citation labels. A new search clears the previous incomplete-result flag, so a subsequent failed read cannot present that old limit as a current result. Known server summaries retain their original uncertainty; unrecognized summaries remain unchanged. Item names, quoted messages, identifiers and submitted queries are preserved literally. Citation times retain the original timestamp and display Taiwan time. Language rendering does not submit another search or send an inquiry. Original ownership, archive/consent eligibility, request cancellation and result limits remain in force; APP and server contracts are unchanged.
