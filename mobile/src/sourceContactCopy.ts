
const copy = {
 weeklyLimit: ['本週 3 次免費代問已用完，可於每週一台灣時間 00:00 重置後使用，或升級尊榮版。原詢問與回覆仍可讀取，已保存操作仍需核對原回執。','Your 3 free inquiries this week are used. They reset Monday at 00:00 Taiwan time, or you can upgrade to Premium. Existing inquiries and replies remain readable; verify any saved operation by its original receipt.'],
 facebookRejected: ['這次代問留言未能通過 Facebook 發布，尚未成功送達賣家；不代表賣家已收到或同意價格。', 'Facebook did not accept the inquiry comment. It was not successfully delivered to the seller and does not mean the seller received it or agreed to a price.'],
 selfAskNotice: ['你可以開啟這件商品的 Facebook 原始貼文，自行向賣家詢問。商品狀態與交易條件仍待確認；不會自動替你傳訊。', 'You can open this item’s original Facebook post and ask the seller yourself. Availability and terms are unconfirmed; no message is sent automatically.'],
 selfAskOriginal: ['前往 Facebook 原文自行詢問', 'Open original Facebook post to ask yourself'],
 revise: ['更正詢問','Correct question'], reopen: ['再次發問','Ask again'],
 revisionDraft: ['修改後送出才會取代尚未轉交的問題；原詢問紀錄會保留。','Only sending the correction replaces questions that have not been forwarded. The original history is retained.'],
 reopenDraft: ['先前詢問已撤回。請確認或修改問題後重新送出；不會自動重送舊問題。','The previous inquiry was withdrawn. Review or edit the question, then send again. Old questions are not resent automatically.'],
 sendRevision: ['送出更正並重新委託','Send correction and authorize forwarding'], sendReopen: ['送出新詢問並重新委託','Send new inquiry and authorize forwarding'],
 cancelEdit: ['取消編輯','Cancel editing'], revisedEvent: ['更正詢問：','Corrected question: '], reopenedEvent: ['再次發問：','New inquiry: '],
 withdrawalPending: ['撤回仍在確認中，確認完成後可再次發問。','Withdrawal is still being confirmed. You can ask again once it is complete.'],
 contactLocation: ['未提供地區；面交地點需聯絡賣家後才知道，寄送不受影響。','No area was provided. Contact the seller to learn the meeting point; shipping is unaffected.'],
 approximateLocation: ['概略位置，非取貨點；實際所在地與取貨方式仍待原賣家確認。','Approximate location, not a pickup point. Confirm the actual location and pickup options with the original seller.'],
 title: ['Wishlist AI 聊聊','Wishlist AI chat'], back: ['返回商品','Back to item'], update: ['更新','Refresh'], price: ['售價待詢問','Ask about price'], item: ['商品ID：','Item ID: '], external: ['外部來源','External source'], original: ['查看原始來源','View original source'],
 route: ['賣家的聯絡方式還在確認。','We are still confirming how to reach the seller.'],
 intro: ['Wishlist AI 協助按本商品來源代問，不是原賣家。代問會由我們的 Facebook 粉絲專頁在原貼文公開留言，附上你寫的問題原文，不含你的帳號資料，請不要寫電話、LINE 或連結。現貨、價格與交易條件尚待確認，不會下訂或付款。','Wishlist AI helps ask about this source item. Our Facebook page asks in a public comment on the original post, quoting your question as you wrote it, without your account details, so do not include a phone number, LINE ID or link. Stock, price and transaction terms still need confirmation. No order or payment is created.'],
 introRuten: ['Wishlist AI 協助按本商品來源代問，不是原賣家。代問會由我們的露天帳號在商品「問與答」公開提問，附上你寫的問題原文，不含你的帳號資料，請不要寫電話、LINE 或連結。現貨、價格與交易條件尚待確認，不會下訂或付款。','Wishlist AI helps ask about this source item. Our Ruten account asks publicly in the item\u2019s Q&A, quoting your question as you wrote it, without your account details, so do not include a phone number, LINE ID or link. Stock, price and transaction terms still need confirmation. No order or payment is created.'],
 introDcard: ['Wishlist AI 協助按本商品來源代問，不是原賣家。代問會由我們的 Dcard 帳號在原文公開留言，附上你寫的問題原文，不含你的帳號資料，請不要寫電話、LINE 或連結。現貨、價格與交易條件尚待確認，不會下訂或付款。','Wishlist AI helps ask about this source item. Our Dcard account asks in a public comment on the original post, quoting your question as you wrote it, without your account details, so do not include a phone number, LINE ID or link. Stock, price and transaction terms still need confirmation. No order or payment is created.'],
 introChat: ['Wishlist AI 協助按本商品來源代問，不是原賣家。代問會由我們的{platform}帳號用平台聊聊私訊賣家，附上你寫的問題原文，不含你的帳號資料，請不要寫電話、LINE 或連結。現貨、價格與交易條件尚待確認，不會下訂或付款。','Wishlist AI helps ask about this source item. Our {platformEn} account messages the seller in the platform\u2019s chat, quoting your question as you wrote it, without your account details, so do not include a phone number, LINE ID or link. Stock, price and transaction terms still need confirmation. No order or payment is created.'],
 introThreads: ['Wishlist AI 協助按本商品來源代問，不是原賣家。代問會由我們的 Threads 帳號在原串文底下公開回覆，附上你寫的問題原文，不含你的帳號資料，請不要寫電話、LINE 或連結。現貨、價格與交易條件尚待確認，不會下訂或付款。','Wishlist AI helps ask about this source item; it is not the seller. Our Threads account replies publicly under the original post with your question as written, without your account details; please do not include a phone number, LINE ID or link. Stock, price and terms are unconfirmed; nothing is ordered or paid.'],
 introGift: ['Wishlist AI 協助按本商品來源代問，不是原賣家。贈物由 Wishlist 用統一的文字向贈送者表示想索取，不附你寫的文字，也不含你的帳號資料；多人想要時，贈送者答應後抽籤選一位。不會下訂或付款。','Wishlist AI helps ask about this source item; it is not the seller. For a giveaway, Wishlist asks the giver in its own words, without your text or account details; when several people want it, one is drawn once the giver agrees. Nothing is ordered or paid.'],
 giftAllowance: ['贈物代問不限次數，也不用代問額度。','Asking about a giveaway has no limit and uses no inquiries.'],
 introOther: ['Wishlist AI 協助按本商品來源代問，不是原賣家。代問會由我們在商品來源平台的帳號聯絡賣家，附上你寫的問題原文，不含你的帳號資料，請不要寫電話、LINE 或連結。現貨、價格與交易條件尚待確認，不會下訂或付款。','Wishlist AI helps ask about this source item. Our account on the item\u2019s source platform contacts the seller, quoting your question as you wrote it, without your account details, so do not include a phone number, LINE ID or link. Stock, price and transaction terms still need confirmation. No order or payment is created.'],
 review: ['此詢問需要人工核查或正在撤回；已保存的外送回執不代表可以繼續轉交。','This inquiry needs human review or withdrawal is in progress. Saved delivery evidence does not authorize further forwarding.'], cancelled: ['後續代問已取消。','Further inquiries have been cancelled.'],
 unavailable: ['來源商品已失效或變更，後續代問已停止；保留原詢問供核查。','The source item is unavailable or has changed. Further inquiries have stopped; the original inquiry remains available for review.'], waiting: ['已接至 Wishlist AI 收件；','Received by Wishlist AI; '], notSent: ['尚未送給賣家','Not sent to the seller'], delivered: ['已人工轉交','Forwarded by a human'], evidence: ['已保存外送回執，後續待核查','Delivery evidence saved; further review required'],
 waitingReply: ['已收到你的問題，正在幫你問賣家。不用重送；賣家回覆後會顯示在這裡，但賣家不一定會回。','We\'ve got your question and are asking the seller for you. No need to send it again. If the seller replies, it will show here, but replies aren\'t guaranteed.'], waitingReplyShort: ['已收到，正在幫你問賣家','Received. Asking the seller for you.'],
 deliveredNotice: ['已記錄代轉回執，等待原賣家回覆；不是成交。','Forwarding evidence recorded. Awaiting the original seller’s reply; no transaction completed.'], compose: ['請輸入商品問題，送出即接至 Wishlist AI 代問收件。','Enter your item question. Send submits it to Wishlist AI for inquiry handling.'], empty: ['輸入你想確認的商品問題；送出後由 Wishlist AI 處理，不需要你另外尋找原賣家。','Enter what you want to confirm about the item. Wishlist AI will handle your submitted inquiry.'], receipt: ['詢問編號：','Inquiry ID: '], seller: ['原賣家回覆 · Wishlist AI 代轉：','Original seller reply · forwarded by Wishlist AI: '], consentEvent: ['已同意代問','Consent recorded'], cancelEvent: ['已取消','Withdrawn'],
 login: ['登入後聯絡賣家','Sign in to contact the seller'], read: ['查詢原操作回執','Check original operation receipt'], purchase: ['我想購買，先代問現貨與條件','Ask about stock and purchase terms'], purchaseDraft: ['我有購買意願。請先確認是否仍在售、價格與數量、實際所在地、取貨方式及交易條件。','I am interested in buying. Please confirm availability, price, quantity, actual location, pickup options and transaction terms.'], question: ['詢問內容','Question'],
 consent: ['按送出即同意 Wishlist AI 按此商品來源代轉本對話問題給核實的原賣家，不附加帳號聯絡資料；不下訂或付款。','Sending authorizes Wishlist AI to forward this item’s questions to the verified original seller, without your account contact details. No order or payment is created.'], send: ['送出並委託聯絡賣家','Send and ask Wishlist AI to contact the seller'], consentButton: ['同意只轉交上列問題給核實的原賣家','Consent to forward only the questions above to the verified original seller'], cancel: ['撤回委託','Withdraw inquiry'],
 pending: ['原操作已保存，結果仍待確認；可讀取回執或明確重新送出原操作。','The original operation is saved and its result is unconfirmed. Read its receipt or explicitly retry the original operation.'], legacy: ['舊版只保存了操作編號；可讀取回執或撤回，無法還原原問題重新送出。','The previous version saved only an operation ID. Read its receipt or withdraw; the original question cannot be reconstructed for retry.'], retry: ['重新送出原操作','Retry original operation'], savedQuestion: ['已保存的原問題','Saved original question'], restore: ['重試恢復已存操作','Retry restoring saved operation'],
 storage: ['無法安全讀取或更新已存操作。請先重試恢復，再送出；原紀錄仍保留。','The saved operation could not be safely read or updated. Retry restoring it before sending. The original record is retained.'], failure: ['操作結果仍待確認，請讀取最新收件回執；不代表已送給賣家。','The result is unconfirmed. Read the latest inquiry receipt; this does not mean it was sent to the seller.'], auth: ['登入狀態需要重新確認。原操作仍保留；登入後請讀取回執。','Sign-in needs to be verified again. The original operation is retained; sign in and read its receipt.'], limited: ['請求暫時受限，原操作仍保留；等待後請讀取回執。','Requests are temporarily limited. The original operation is retained. Read its receipt after the wait.'], wait: ['{seconds} 秒後可再試。','Try again in {seconds}s.'], changed: ['問題內容已更新，請重新閱讀後再次確認同意','The questions have changed. Read them again before confirming consent.'], noRoom: ['尚無相符的已存詢問，請重新讀取後繼續。','No matching saved inquiry is available. Read again before continuing.'], stopped: ['撤回已確認，先前未確認的操作不會再重送。','Withdrawal is confirmed. The earlier unresolved operation will not be retried.'],
} satisfies Record<string, [string, string]>;
export function sourceContactText(key: keyof typeof copy, values: Record<string, string | number> = {}) {
 return copy[key][0].replace(/\{([a-zA-Z]+)\}/g, (match, field: string) => values[field] === undefined ? match : String(values[field]));
}

// Board 1459 (Mac wording, 2026-12-31): waiting, expired and re-prepared transfers all reach the
// buyer as TRANSFER_RESERVED with no input box, so they share one notice that never says expired
// and never asks for a question. Only a state that really shows the input may say compose.
export type SourceContactRoomState = { state: string; available: boolean; delivered: boolean; transferIssue?: unknown };
export function sourceContactCanCompose(room: SourceContactRoomState | null, editing = false) {
 return !room || room.available && (['INQUIRY', 'DELIVERED'].includes(room.state) || editing && ['WAITING_ROUTE', 'CANCELLED'].includes(room.state));
}
export function sourceContactNoticeKey(room: SourceContactRoomState | null): keyof typeof copy {
 if (room?.transferIssue) return 'facebookRejected';
 if (!room) return 'empty';
 if (['DELIVERY_REQUIRES_REVIEW', 'CANCEL_REQUESTED'].includes(room.state)) return 'review';
 if (room.state === 'CANCELLED') return 'cancelled';
 if (!room.available) return 'unavailable';
 if (room.state === 'WAITING_ROUTE') return 'waiting';
 if (room.state === 'TRANSFER_RESERVED') return 'waitingReply';
 if (room.state === 'DELIVERED' && room.delivered) return 'deliveredNotice';
 return 'compose';
}

// The chat's opening note names how the question reaches this item's seller (2026-11-30: every listed platform relays).
// A giveaway is asked in Wishlist's own words for everyone (server giftRound.ts), so no text of the person's is attached.
export function sourceRelayIntro(canonicalUrl: string, gift = false) {
 if (gift) return sourceContactText('introGift');
 let host = ''; try { host = new URL(canonicalUrl).hostname; } catch { /* unknown source */ }
 if (host === 'www.facebook.com') return sourceContactText('intro');
 if (host === 'www.ruten.com.tw') return sourceContactText('introRuten');
 if (host === 'www.dcard.tw') return sourceContactText('introDcard');
 if (host === 'tw.carousell.com') return sourceContactText('introChat', { platform: '旋轉拍賣', platformEn: 'Carousell' });
 if (host === 'shopee.tw') return sourceContactText('introChat', { platform: '蝦皮', platformEn: 'Shopee' });
 if (host === 'www.threads.com') return sourceContactText('introThreads');
 return sourceContactText('introOther');
}
