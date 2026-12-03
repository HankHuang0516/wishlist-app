import { NativeDisclosure } from './NativeDisclosure';
import { SellerStorefront } from './SellerStorefront';
import { ChatPhotoAttachment, ChatMessagePhoto } from './ChatPhotoAttachment';
import { SourceLeadInquiry, type SourceChatContext } from './SourceLeadExplorer';
import { ChatReportSheet } from './ChatReportSheet';
import { ChatMessageBubble } from './ChatPresentation';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, DeviceEventEmitter, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, ViewToken } from 'react-native';
import { SafeAreaModal } from './SafeAreaModal';
import { ChatInboxList, type SourceInquiryThread } from './ChatInboxList';
import * as Crypto from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { ApiError, createApi } from './api';
import { ChatDataError, ChatMessage, ChatRoomRecord, mergeMessages, messageBody, parseChatInbox, parseChatMessage, parseChatRoom, parseMessagePage, retainMemberMessages } from './chatData';
import { pendingRequestKey, privatePendingStore } from './nativePendingStore';
import { PendingStoreError } from './pendingStore';
import { MeetupSheet } from './MeetupSheet';
import { MeetupRecord, parseMeetup } from './meetupData';
import { PrivateListingPhoto } from './PrivateListingPhoto';
import type { PublicListing } from './listingSearch';
import { iosColors, iosRadius, iosShadow, iosSpacing, iosType, minimumTapSize } from './iosTheme';
// The rooms themselves are drawn by App over whatever screen opened them (ChatRoom, SourceChatModal); the inbox only lists them
// and reads them again when one closes. `visible`: 社交 is the tab on screen (it stays mounted while hidden; no polling then).
type Props = { api: ReturnType<typeof createApi>; apiUrl: string; token: string; userId: number; visible?: boolean; activeSourceChat?:SourceChatContext|null;onSourceChatChange?:(context:SourceChatContext|null)=>void; activeRoom: string | null; onRoomChange: (id: string | null) => void };
const listingPrice = (room: ChatRoomRecord) => room.listing.price === null ? '售價未提供' : `NT$${room.listing.price.toLocaleString('zh-TW')}`;
function ChatListingPhoto({ room, apiUrl, token }: { room: ChatRoomRecord; apiUrl: string; token: string }) {
  return <View style={s.photoShell}>{room.listingAvailable && room.listing.thumbnailUrl && token
    ? <PrivateListingPhoto thumbnailUrl={room.listing.thumbnailUrl} apiUrl={apiUrl} token={token} label="聊天商品照片" style={s.photo} qaStatus={false} />
    : <Ionicons name="image-outline" size={25} color={iosColors.tertiaryLabel} />}</View>;
}

export function ChatInbox({ api, apiUrl, token, userId, visible = true, activeRoom, onRoomChange, activeSourceChat, onSourceChatChange }: Props) {
  const [sourceThreads,setSourceThreads]=useState<SourceInquiryThread[]>([]),[sourceError,setSourceError]=useState(''),[sourceCursor,setSourceCursor]=useState<string|null>(null);
  const [rooms, setRooms] = useState<ChatRoomRecord[]>([]); const [cursor, setCursor] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const sequence = useRef(0); const alive = useRef(true); const loading = useRef(false);
  async function load(next?: string) {
    if (loading.current) return; loading.current = true; const current = ++sequence.current; setBusy(true); setError('');
    try {
      const page = parseChatInbox(await api<unknown>('/chat/conversations?limit=25' + (next ? '&cursor=' + next : '')), userId);
      if (alive.current && current === sequence.current) {
        setRooms(old => next ? [...new Map([...old, ...page.items].map(room => [room.id, room])).values()] : page.items); setCursor(page.nextCursor);
      }
    } catch { if (alive.current && current === sequence.current) setError('暫時無法載入聊天；請確認網路後重試。'); }
    finally { if (alive.current && current === sequence.current) { setBusy(false); loading.current = false; } }
  }
  async function loadSources(next?:string) {
    try{const p=await api<{items:{id:string;state:string;context:SourceChatContext;unreadCount?:number;activityAt?:string}[];nextCursor:string|null}>('/source-leads/inquiries/mine'+(next?'?cursor='+next:''));
      if(!Array.isArray(p.items)||p.items.length>25||p.items.some(t=>!t.context||t.context.id.length!==36||typeof t.context.title!=='string'||typeof t.context.canonicalUrl!=='string'||!t.context.canonicalUrl.startsWith('https://')))throw Error();
      if(alive.current){setSourceThreads(old=>next?[...new Map([...old,...p.items].map(t=>[t.id,t])).values()]:p.items);setSourceCursor(p.nextCursor);setSourceError('');}
    }catch{if(alive.current)setSourceError('Wishlist AI 代問收件暫時無法讀取，請重試。');}
  }
  useEffect(()=>{void loadSources();},[api,userId,activeSourceChat]);
  useEffect(() => { alive.current = true; void load(); const timer = setInterval(() => { if (AppState.currentState === 'active' && !activeRoom && visibleRef.current) void load(); }, 30_000); return () => { alive.current = false; sequence.current++; loading.current = false; clearInterval(timer); }; }, [api, userId, activeRoom]);
  const visibleRef = useRef(visible); visibleRef.current = visible;
  useEffect(() => { if (visible) void load(); }, [visible]);
  return <View style={s.screen}>
    <ChatInboxList rooms={rooms} sourceThreads={sourceThreads} apiUrl={apiUrl} token={token} userId={userId}
      busy={busy} error={error} sourceError={sourceError} cursor={cursor} sourceCursor={sourceCursor}
      onRoomChange={onRoomChange} onSourceChatChange={onSourceChatChange}
      onRefresh={() => void load()} onLoadMore={() => { if (cursor) void load(cursor); }}
      onRefreshSources={() => void loadSources()} onLoadMoreSources={() => { if (sourceCursor) void loadSources(sourceCursor); }} />
  </View>;
}
/** A 代問 room over the screen that opened it. Back closes it first and only then calls onClose (on iOS after the slide-out),
 * so what onClose reopens can show (iOS shows one modal at a time). backLabel: where back goes when it is not the product. */
export function SourceChatModal({ api, apiUrl, userId, context, backLabel, onClose }: { api: Props['api']; apiUrl: string; userId: number; context: SourceChatContext; backLabel?: string; onClose: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const leave = () => { if (Platform.OS === 'ios') setLeaving(true); else onClose(); };
  return <SafeAreaModal visible={!leaving} onDismiss={() => { if (leaving) onClose(); }} animationType="slide" contentStyle={s.screen} onRequestClose={leave}>
    <SourceLeadInquiry api={api} apiUrl={apiUrl} userId={userId} context={context} backLabel={backLabel} onBack={leave} />
  </SafeAreaModal>;
}

/** Where a room was left for another one (its 賣場 and the product the new chat started from), to reopen on the way back. */
export type RoomReturn = { sellerId: number; listing: PublicListing | null };
// A product chat over the screen that opened it. Back closes it first and then calls onClose (on iOS after the slide-out), so
// App can reopen the room or product it came from. returning: this room is being returned to; reopen its 賣場 and product.
export function ChatRoom({ api, apiUrl, token, userId, roomId, onClose, onOpenRoom, returning }: { api: Props['api']; apiUrl: string; token: string; userId: number; roomId: string; onClose: () => void; onOpenRoom:(id:string,back?:RoomReturn)=>void; returning?: RoomReturn | null }) {
  const [leaving, setLeaving] = useState(false), nextBack = useRef<RoomReturn | undefined>(undefined);
  const [pendingListing, setPendingListing] = useState<PublicListing | null>(returning?.listing ?? null), [restoredListing, setRestoredListing] = useState<PublicListing | null>(null);
  const leave = () => { if (Platform.OS === 'ios') setLeaving(true); else onClose(); };
  const [photoPending,setPhotoPending]=useState(true);
  const [nextRoom,setNextRoom]=useState<string|null>(null);
  const [sellerId,setSellerId]=useState<number|null>(null);
  const { fontScale, width } = useWindowDimensions();
  const [reportMessage, setReportMessage] = useState<string | null | undefined>(undefined);
  const [showMeetup, setShowMeetup] = useState(false);
  const [meetupPreview, setMeetupPreview] = useState<MeetupRecord | null>(null);
  const [meetupIssue, setMeetupIssue] = useState('');
  const [room, setRoom] = useState<ChatRoomRecord | null>(null); const [messages, setMessages] = useState<ChatMessage[]>([]); const [before, setBefore] = useState<number | null>(null);
  const [text, setText] = useState(''); const [pending, setPending] = useState<string | null>(null); const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false); const [manualRefreshing, setManualRefreshing] = useState(false); const [error, setError] = useState('');
  const alive = useRef(true); const loading = useRef(false); const sending = useRef(false); const pendingRef = useRef<string | null>(null); const key = useRef<string | null>(null); const messagesRef = useRef<ChatMessage[]>([]); const roomRef = useRef<ChatRoomRecord | null>(null);
  const initialHistoryRead = useRef(false);
  const viewSequence = useRef(0); const meetupSequence = useRef(0); const readTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); const reading = useRef(false);
  const read = useRef<() => Promise<void>>(async () => undefined);
  read.current = async () => {
    const current = roomRef.current; const throughSequence = viewSequence.current;
    if (!current || reading.current || AppState.currentState !== 'active' || throughSequence <= current.lastReadSequence) return;
    reading.current = true;
    try { const updated = parseChatRoom(await api<unknown>('/chat/conversations/' + roomId + '/read', { method: 'POST', body: JSON.stringify({ throughSequence }) }), userId); if (alive.current) { admitRoom(updated); DeviceEventEmitter.emit('wishlist:chat-read'); } }
    catch { /* Do not claim read success; a later visible-message update retries. */ }
    finally { reading.current = false; }
  };
  const viewable = useRef(({ viewableItems }: { viewableItems: ViewToken<ChatMessage>[] }) => {
    for (const token of viewableItems) if (token.isViewable) viewSequence.current = Math.max(viewSequence.current, token.item.sequence);
    clearTimeout(readTimer.current); readTimer.current = setTimeout(() => void read.current(), 1000);
  }).current;
  function append(next: ChatMessage[]) {
    const merged = mergeMessages(messagesRef.current, next); const retained = roomRef.current ? retainMemberMessages(merged, roomRef.current) : merged; messagesRef.current = retained; setMessages(retained);
  }
  function admitRoom(current: ChatRoomRecord) {
    roomRef.current = current; setRoom(current);
    messagesRef.current = retainMemberMessages(messagesRef.current, current); setMessages(messagesRef.current);
    if (current.archived) { meetupSequence.current++; setMeetupPreview(null); setMeetupIssue(''); setShowMeetup(false); }
  }
  async function refreshMeetup(current: ChatRoomRecord) {
    const sequence = ++meetupSequence.current;
    if (current.archived) return;
    try {
      const response = await api<{ appointment: unknown }>('/chat/conversations/' + roomId + '/meetup');
      const appointment = parseMeetup(response.appointment, current);
      if (alive.current && sequence === meetupSequence.current) { setMeetupPreview(appointment); setMeetupIssue(''); }
    } catch {
      if (alive.current && sequence === meetupSequence.current) { setMeetupPreview(null); setMeetupIssue('面交狀態暫時無法確認，請開啟預約頁重試。'); }
    }
  }
  async function acknowledge(message: ChatMessage) {
    if (!pendingRef.current || !key.current) return;
    const body = JSON.parse(pendingRef.current);
    if (message.senderUserId === userId && message.clientMessageId === body.clientMessageId && message.text === body.text) {
      await privatePendingStore.clear(key.current, pendingRef.current);
      if (alive.current) { pendingRef.current = null; setPending(null); setText(''); }
    }
  }
  async function refresh(older?: number) {
    if (loading.current) return; loading.current = true; setError('');
    try {
      const current = parseChatRoom(await api<unknown>('/chat/conversations/' + roomId), userId);
      if (!alive.current) return; admitRoom(current); if (!older) void refreshMeetup(current);
      // An early send/photo acknowledgment is not a baseline history cursor.
      const last = initialHistoryRead.current ? messagesRef.current.at(-1)?.sequence : undefined;
      const query = older ? '&beforeSequence=' + older : last !== undefined ? '&afterSequence=' + last : '';
      let page = parseMessagePage(await api<unknown>('/chat/conversations/' + roomId + '/messages?limit=50' + query), current);
      if (!alive.current) return; append(page.items); for (const m of page.items) await acknowledge(m);
      if (older || last === undefined) setBefore(page.nextBeforeSequence);
      initialHistoryRead.current = true;
      // Bounded catch-up pages; the next foreground poll continues if >250
      // unseen messages accumulated rather than loading an unbounded history.
      for (let count = 0; !older && page.nextAfterSequence !== null && count < 4; count++) {
        page = parseMessagePage(await api<unknown>('/chat/conversations/' + roomId + '/messages?limit=50&afterSequence=' + page.nextAfterSequence), current);
        if (!alive.current) return; append(page.items); for (const m of page.items) await acknowledge(m);
      }
      if (!older) void read.current();
    } catch (failure) { if (alive.current) setError(failure instanceof ChatDataError ? failure.message : '暫時無法更新聊天，待確認訊息仍保留；請重試。'); }
    finally { loading.current = false; }
  }
  async function refreshByUser() {
    if (manualRefreshing) return;
    setManualRefreshing(true);
    try { await refresh(); } finally { if (alive.current) setManualRefreshing(false); }
  }
  async function restore() {
    setReady(false); setError('');
    try {
      const requestKey = await pendingRequestKey(apiUrl, userId, 'message.' + roomId); const saved = await privatePendingStore.get(requestKey);
      if (saved) { const body = JSON.parse(saved); const parsed = messageBody(body.clientMessageId, body.text); if (JSON.stringify(parsed) !== saved) throw new ChatDataError(); }
      if (!alive.current) return; key.current = requestKey; pendingRef.current = saved; setPending(saved); if (saved) setText(JSON.parse(saved).text); setReady(true);
      await refresh();
      if (saved && alive.current && roomRef.current) {
        try { const receipt = parseChatMessage(await api<unknown>('/chat/conversations/' + roomId + '/messages/by-client-id/' + JSON.parse(saved).clientMessageId), roomRef.current); await acknowledge(receipt); if (alive.current) append([receipt]); }
        catch (failure) { if (!(failure instanceof ApiError && failure.status === 404)) throw failure; }
      }
    } catch { if (alive.current) setError('無法恢復待確認訊息。請重試恢復；不會丟棄識別碼重複傳送。'); }
  }
  useEffect(() => {
    alive.current = true; void restore(); const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 15_000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { alive.current = false; meetupSequence.current++; clearInterval(timer); clearTimeout(readTimer.current); subscription.remove(); };
  }, []);
  async function send() {
    const current = roomRef.current;
    if (photoPending || !ready || !current || current.archived || !key.current || sending.current || (current.blocked && !pendingRef.current)) return;
    sending.current = true; setBusy(true); setError('');
    try {
      const body = pendingRef.current ?? JSON.stringify(messageBody(Crypto.randomUUID(), text));
      await privatePendingStore.save(key.current, body); pendingRef.current = body; if (alive.current) setPending(body);
      const sent = parseChatMessage(await api<unknown>('/chat/conversations/' + roomId + '/messages', { method: 'POST', body }), current);
      const candidate = JSON.parse(body);
      if (sent.senderUserId !== userId || sent.clientMessageId !== candidate.clientMessageId || sent.text !== candidate.text) throw new ChatDataError();
      await acknowledge(sent); if (alive.current) { append([sent]); void refresh(); }
    } catch (failure) { if (alive.current) {
      if (failure instanceof PendingStoreError) setReady(false);
      setError(failure instanceof ChatDataError ? failure.message : failure instanceof PendingStoreError ? '無法安全保存或確認待送訊息，請重試恢復。尚未重新建立傳送請求。' : '尚未確認訊息送出；重試會使用相同識別碼與文字。也可返回收件匣稍後確認。');
    } }
    finally { sending.current = false; if (alive.current) setBusy(false); }
  }
  async function block() {
    const current = roomRef.current; if (!current || current.archived || sending.current) return; sending.current = true; setBusy(true); setError('');
    const other = current.buyerUserId === userId ? current.sellerUserId : current.buyerUserId;
    try { await api('/chat/blocks/' + other, { method: current.blockedByMe ? 'DELETE' : 'POST', body: '{}' }); await refresh(); }
    catch { if (alive.current) setError('無法確認封鎖狀態，請重新載入。'); }
    finally { sending.current = false; if (alive.current) setBusy(false); }
  }
  const inputDisabled = photoPending || !ready || busy || !!pending || !!room?.blocked || !!room?.archived;
  const compactMeetup = fontScale >= 1.5 && !!meetupPreview;
  const meetupStatus = meetupPreview?.status === 'PROPOSED' ? '提議中' : meetupPreview?.status === 'CONFIRMED' ? '已確認' : meetupPreview?.status === 'COMPLETED' ? '已完成' : '已取消';
  const meetupDate = meetupPreview ? new Date(meetupPreview.startsAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const meetupActionLabel = meetupPreview?.status === 'CANCELLED' || meetupPreview?.status === 'COMPLETED' ? '查看面交預約詳情' : '查看面交預約詳情並確認或調整';
  const meetupThread = room && !room.archived ? <View style={s.meetupThread}>
    {!meetupPreview && <Pressable accessibilityRole="button" accessibilityLabel="查看或提議面交預約" style={s.meetupButton} onPress={() => setShowMeetup(true)}><Ionicons name="calendar-outline" color={iosColors.tint} size={20} /><Text style={s.meetupText}>查看或提議面交預約</Text></Pressable>}
    {compactMeetup && meetupPreview && <Pressable accessibilityRole="button" accessibilityLabel={meetupActionLabel} accessibilityValue={{ text: `面交預約${meetupStatus}，第 ${meetupPreview.version} 版，${meetupDate} 台灣時間，${meetupPreview.placeName}` }} style={s.meetupCompact} onPress={() => setShowMeetup(true)}>
      <Ionicons name="calendar-outline" color={iosColors.tint} size={20} /><View style={s.meetupCompactBody}><Text numberOfLines={1} style={s.meetupCompactTitle}>{meetupStatus} · 第 {meetupPreview.version} 版</Text><Text numberOfLines={2} style={s.meetupCompactDetail}>{meetupDate} · {meetupPreview.placeName}</Text></View><Ionicons name="chevron-forward" size={16} color={iosColors.tint} />
    </Pressable>}
    {meetupPreview && !compactMeetup && <View style={s.meetupPreview}>
      <View style={s.meetupPreviewHeader}><Ionicons name="calendar-outline" color={iosColors.tint} size={20} /><Text style={s.meetupPreviewTitle}>面交預約 · {meetupStatus}</Text><Text style={s.meetupVersion}>第 {meetupPreview.version} 版</Text></View>
      <Text style={s.meetupPreviewDetail}>{meetupDate}（台灣時間）</Text>
      <Text style={s.meetupPreviewDetail}>{meetupPreview.placeName}</Text>
      {meetupPreview.status === 'PROPOSED' && <Text style={s.meetupPreviewHint}>時間與地點仍待雙方確認，請在預約詳情核對後回覆。</Text>}
      <Pressable accessibilityRole="button" accessibilityLabel={meetupActionLabel} style={s.meetupPreviewAction} onPress={() => setShowMeetup(true)}><Text style={s.meetupText}>{meetupPreview.status === 'CANCELLED' || meetupPreview.status === 'COMPLETED' ? '查看預約詳情' : '查看詳情並確認或調整'}</Text><Ionicons name="chevron-forward" size={16} color={iosColors.tint} /></Pressable>
    </View>}
    {!!meetupIssue && <Text accessibilityRole="alert" style={s.meetupIssue}>{meetupIssue}</Text>}
  </View> : null;
  return <SafeAreaModal visible={!nextRoom&&!leaving} onShow={()=>{if(returning&&sellerId===null)setSellerId(returning.sellerId);}} onDismiss={()=>{if(nextRoom&&alive.current)onOpenRoom(nextRoom,nextBack.current);else if(leaving)onClose();}} animationType="slide" onRequestClose={leave} contentStyle={s.roomScreen}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
    <View style={s.roomHeader}><Pressable accessibilityRole="button" accessibilityLabel="返回" style={s.roomBack} onPress={leave}><Ionicons name="chevron-back" color={iosColors.tint} size={22} /><Text style={s.backText}>返回</Text></Pressable><Text numberOfLines={1} accessibilityLabel={room?.listing.title || '商品聊天'} style={s.roomHeading}>{fontScale >= 1.5 || width < 360 ? '商品聊天' : room?.listing.title || '商品聊天'}</Text><View style={s.roomHeaderActions}><Pressable accessibilityRole="button" accessibilityLabel="更新聊天" disabled={manualRefreshing} style={s.roomRefresh} onPress={() => void refreshByUser()}>{manualRefreshing ? <ActivityIndicator size="small" /> : <Ionicons name="refresh-outline" color={iosColors.tint} size={21} />}</Pressable><Pressable accessibilityRole="button" disabled={busy || !room || room.archived} style={s.roomBlock} onPress={() => void block()}><Text style={s.blockText}>{room?.blockedByMe ? '解除封鎖' : '封鎖'}</Text></Pressable></View></View>
    {room && <View style={s.productContext}><ChatListingPhoto room={room} apiUrl={apiUrl} token={token} /><View style={s.productContextBody}><Text numberOfLines={fontScale >= 1.5 ? 2 : 1} style={s.productTitle}>{room.listing.title}</Text><Text style={s.productPrice}>{listingPrice(room)}{room.listingAvailable ? '' : ' · 已停止刊登'}</Text></View></View>}
    {room && (!room.listingAvailable || room.blocked) && <Text style={s.notice}>{room.archived ? '聊天室已封存，不能再傳送訊息或預約面交。若對方刪除帳號，其訊息與私密預約也會移除。' : room.blocked ? '已封鎖，停止傳送新訊息；歷史仍可查看。' : '商品已停止刊登；請與對方確認交易狀態。'}</Text>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {room && <View style={s.contextActions}>{room.sellerUserId!=null && <Pressable accessibilityRole="button" style={s.contextAction} onPress={()=>setSellerId(room.sellerUserId)}><Ionicons name="storefront-outline" size={18} color={iosColors.tint}/><Text style={s.contextActionText}>查看賣場</Text></Pressable>}{!room.archived && <Pressable accessibilityRole="button" accessibilityLabel="檢舉聊天內容或對方" style={s.contextAction} onPress={()=>setReportMessage(null)}><Ionicons name="flag-outline" size={18} color={iosColors.secondaryLabel}/><Text style={s.contextActionText}>檢舉</Text></Pressable>}</View>}
    <FlatList inverted data={[...messages].reverse()} keyExtractor={m => m.id} contentContainerStyle={s.list} onViewableItemsChanged={viewable} viewabilityConfig={{ itemVisiblePercentThreshold: 80, minimumViewTime: 500 }} renderItem={({ item }) => { const mine = item.senderUserId === userId; return <View>{item.photoHash&&<ChatMessagePhoto message={item} apiUrl={apiUrl} token={token} mine={mine}/>}{!item.photoHash&&<ChatMessageBubble text={item.text} mine={mine} time={item.createdAt}/>}{!mine && room && !room.archived && <Pressable accessibilityRole="button" accessibilityLabel="檢舉這則訊息" style={s.messageReport} onPress={() => setReportMessage(item.id)}><Text style={s.small}>檢舉這則訊息</Text></Pressable>}</View>; }} ListHeaderComponent={meetupThread} ListEmptyComponent={room && !error ? <Text style={s.text}>還沒有訊息，打聲招呼吧。</Text> : null} ListFooterComponent={before ? <Pressable accessibilityRole="button" style={s.chip} onPress={() => void refresh(before)}><Text style={s.text}>載入較早訊息</Text></Pressable> : null} />
    {room&&<ChatPhotoAttachment room={room} api={api} apiUrl={apiUrl} userId={userId} disabled={!ready||busy||!!pending||room.blocked||room.archived} onPendingChange={setPhotoPending} onSent={message=>{append([message]);void refresh();}}/>}
    <View style={s.composer}>{pending && <Text style={s.small}>{room?.archived ? '聊天室已封存，待確認訊息不會重新送出。可更新聊天核對先前結果。' : '訊息傳送結果待確認。原內容已安全保存，請先確認傳送結果。'}</Text>}{!ready && <Pressable accessibilityRole="button" style={s.chip} onPress={() => void restore()}><Text style={s.text}>重試恢復</Text></Pressable>}<View style={s.composerRow}><TextInput placeholderTextColor={iosColors.secondaryLabel} testID="商品聊天訊息" accessibilityLabel="商品聊天訊息" accessibilityState={{ disabled: inputDisabled }} placeholder="輸入訊息，預約前請確認商品狀態" value={text} onChangeText={setText} maxLength={2000} multiline editable={!inputDisabled} style={[s.input, s.composerInput]} /><Pressable accessibilityRole="button" accessibilityLabel={pending ? '確認傳送結果' : '傳送'} disabled={photoPending || busy || !ready || !room || room.archived || (!pending && (!text.trim() || room.blocked))} style={[s.sendButton, (busy || !ready || !room || room.archived || (!pending && (!text.trim() || room.blocked))) && s.sendDisabled]} onPress={() => { if(pending)void restore();else void send(); }}><Ionicons name={pending?'refresh':'send'} size={23} color={iosColors.white} /></Pressable></View>{pending&&<NativeDisclosure title="更多復原選項"><Text style={s.small}>查核後仍未收到時，可明確重試相同訊息；不會建立新的識別碼。</Text><Pressable accessibilityRole="button" disabled={busy||!ready||room?.archived||photoPending} style={s.chip} onPress={()=>void send()}><Text style={s.text}>重試相同訊息</Text></Pressable></NativeDisclosure>}{busy && <ActivityIndicator />}</View>
    {sellerId!==null&&<SafeAreaModal visible animationType="slide" onShow={()=>{if(pendingListing){setRestoredListing(pendingListing);setPendingListing(null);}}} onRequestClose={()=>{setSellerId(null);setRestoredListing(null);}} contentStyle={s.screen}><SellerStorefront key={sellerId} api={api} apiUrl={apiUrl} userId={userId} sellerId={sellerId} initialSelected={restoredListing} onClose={()=>{setSellerId(null);setRestoredListing(null);}} onOpenChat={(id,from)=>{const back={sellerId,listing:from??null};setSellerId(null);setRestoredListing(null);if(id===roomId)return;if(Platform.OS==='ios'){nextBack.current=back;setNextRoom(id);}else onOpenRoom(id,back);}}/></SafeAreaModal>}
    {reportMessage !== undefined && room && !room.archived && <ChatReportSheet api={api} apiUrl={apiUrl} userId={userId} roomId={roomId} reportedUserId={(room.buyerUserId === userId ? room.sellerUserId : room.buyerUserId)!} messageId={reportMessage} onClose={() => setReportMessage(undefined)} />}
    {showMeetup && room && !room.archived && <MeetupSheet key={room.id} api={api} apiUrl={apiUrl} userId={userId} room={room} onClose={() => { setShowMeetup(false); void refresh(); }} />}
  </KeyboardAvoidingView></SafeAreaModal>;
}
const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: iosColors.background }, flex: { flex: 1 }, header: { minHeight: 56, flexDirection: 'row', gap: iosSpacing.xs, paddingHorizontal: iosSpacing.sm, paddingVertical: iosSpacing.xs, alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: iosColors.separator }, heading: { ...iosType.title, color: iosColors.label }, title: { ...iosType.headline, color: iosColors.label }, text: { ...iosType.body, color: iosColors.label }, small: { ...iosType.footnote, color: iosColors.secondaryLabel },
  photoShell: { width: 56, height: 56, borderRadius: iosRadius.small, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: iosColors.surfaceSecondary },
  photo: { width: 56, height: 56, borderRadius: iosRadius.small },
  contextActions: { flexDirection: 'row', flexWrap: 'wrap', gap: iosSpacing.sm, paddingHorizontal: iosSpacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: iosColors.separator },
  contextAction: { minHeight: minimumTapSize, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: iosSpacing.xs, paddingHorizontal: iosSpacing.sm },
  contextActionText: { ...iosType.subheadline, color: iosColors.tint },
  messageReport: { alignSelf: 'flex-start', minHeight: minimumTapSize, justifyContent: 'center', paddingHorizontal: iosSpacing.md },
  roomScreen: { flex: 1, backgroundColor: iosColors.surface },
  roomHeader: { minHeight: 52, paddingHorizontal: iosSpacing.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: iosColors.separator },
  roomBack: { minWidth: 68, minHeight: minimumTapSize, flexDirection: 'row', alignItems: 'center' },
  backText: { ...iosType.subheadline, color: iosColors.tint },
  roomHeading: { ...iosType.headline, color: iosColors.label, textAlign: 'center', flex: 1 },
  roomHeaderActions: { flexDirection: 'row', alignItems: 'center' },
  roomRefresh: { minWidth: minimumTapSize, minHeight: minimumTapSize, alignItems: 'center', justifyContent: 'center' },
  roomBlock: { minWidth: 68, minHeight: minimumTapSize, alignItems: 'flex-end', justifyContent: 'center' },
  blockText: { ...iosType.subheadline, color: iosColors.danger },
  productContext: { minHeight: 72, margin: iosSpacing.sm, padding: iosSpacing.xs, borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, borderRadius: iosRadius.control,
    flexDirection: 'row', alignItems: 'center', gap: iosSpacing.sm, backgroundColor: iosColors.surface },
  productContextBody: { flex: 1, minWidth: 0, gap: iosSpacing.xxs },
  productTitle: { ...iosType.subheadline, fontWeight: '700', color: iosColors.label },
  productPrice: { ...iosType.subheadline, fontWeight: '700', color: iosColors.label },
  meetupThread: { gap: iosSpacing.xs },
  meetupButton: { minHeight: minimumTapSize, borderWidth: 1, borderColor: iosColors.tint,
    borderRadius: iosRadius.control, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: iosSpacing.xs },
  meetupText: { ...iosType.subheadline, fontWeight: '700', color: iosColors.tint },
  meetupPreview: { paddingHorizontal: iosSpacing.md, paddingTop: iosSpacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, borderRadius: iosRadius.card, backgroundColor: iosColors.surfaceSecondary, gap: iosSpacing.xxs },
  meetupPreviewHeader: { flexDirection: 'row', alignItems: 'center', gap: iosSpacing.xs },
  meetupPreviewTitle: { ...iosType.headline, color: iosColors.label, flex: 1 },
  meetupVersion: { ...iosType.footnote, color: iosColors.secondaryLabel },
  meetupPreviewDetail: { ...iosType.subheadline, color: iosColors.label },
  meetupPreviewHint: { ...iosType.footnote, color: iosColors.secondaryLabel },
  meetupPreviewAction: { minHeight: minimumTapSize, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: iosColors.separator },
  meetupCompact: { minHeight: minimumTapSize, padding: iosSpacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, borderRadius: iosRadius.card, flexDirection: 'row', alignItems: 'center', gap: iosSpacing.xs, backgroundColor: iosColors.surfaceSecondary },
  meetupCompactBody: { flex: 1, minWidth: 0 },
  meetupCompactTitle: { ...iosType.subheadline, fontWeight: '700', color: iosColors.label },
  meetupCompactDetail: { ...iosType.footnote, color: iosColors.secondaryLabel },
  meetupIssue: { ...iosType.footnote, color: iosColors.danger },
  composerRow: { flexDirection: 'row', alignItems: 'center', gap: iosSpacing.xs },
  composerInput: { flex: 1 },
  sendButton: { width: minimumTapSize, height: minimumTapSize, borderRadius: minimumTapSize / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: iosColors.tint },
  sendDisabled: { opacity: 0.45 },
  list: { padding: iosSpacing.md, gap: iosSpacing.sm },
  card: { padding: iosSpacing.md, borderRadius: iosRadius.card, backgroundColor: iosColors.surface, gap: iosSpacing.xs, ...iosShadow }, chip: { minHeight: minimumTapSize, paddingHorizontal: iosSpacing.md, paddingVertical: iosSpacing.sm, borderRadius: iosRadius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, backgroundColor: iosColors.surface, justifyContent: 'center', alignItems: 'center' }, button: { minHeight: minimumTapSize, paddingHorizontal: iosSpacing.md, paddingVertical: iosSpacing.sm, borderRadius: iosRadius.pill, backgroundColor: iosColors.tint, justifyContent: 'center', alignItems: 'center' }, white: { color: iosColors.white, ...iosType.headline }, error: { color: iosColors.danger, ...iosType.subheadline, padding: iosSpacing.sm, backgroundColor: iosColors.dangerSoft }, notice: { padding: iosSpacing.sm, color: iosColors.secondaryLabel, ...iosType.subheadline }, bubble: { paddingHorizontal: iosSpacing.md, paddingVertical: 10, borderRadius: 18, maxWidth: '82%', gap: iosSpacing.xxs }, mine: { alignSelf: 'flex-end', backgroundColor: iosColors.tint, borderBottomRightRadius: 5 }, mineText: { color: iosColors.white }, mineMeta: { color: '#D9ECFF' }, theirs: { alignSelf: 'flex-start', backgroundColor: iosColors.surface, borderBottomLeftRadius: 5, ...iosShadow }, composer: { padding: iosSpacing.sm, gap: iosSpacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: iosColors.separator, backgroundColor: iosColors.surface }, input: { maxHeight: 130, minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, borderRadius: iosRadius.card, paddingHorizontal: iosSpacing.md, paddingVertical: iosSpacing.sm, backgroundColor: iosColors.surfaceSecondary, fontSize: 17, color: iosColors.label }, row: { flexDirection: 'row', alignItems: 'center', gap: iosSpacing.xs },
});
