import { AppModal } from './src/AppModal';
import { GuestEntryScreen } from './src/GuestEntryScreen';
import {ProductInterestProvider} from './src/ProductInterestView';
import { SafeAreaModal } from './src/SafeAreaModal';
import * as Notifications from 'expo-notifications';
import { useNativeNotifications } from './src/nativeNotifications';
import { NotificationSettingsScreen } from './src/NotificationSettingsScreen';
import { useNativeUnreadCount } from './src/useNativeUnreadCount';
import { type SourceChatContext } from './src/SourceLeadExplorer';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import * as SecureStore from 'expo-secure-store';
import { Ionicons } from '@expo/vector-icons';
import { ApiError, createApi, registerVisualQaRuntimeApplicationId } from './src/api';
import { parseSessionUser, restoreSession, SESSION_KEY, sessionEndedOnDevice, sessionIssueMessage } from './src/session';
import type { SessionUser, SessionIssue } from './src/session';
import { ListingComposer } from './src/ListingComposer';
import { ListingBatchComposer } from './src/ListingBatchComposer';
import { ExploreScreen } from './src/ExploreScreen';
import { ChatInbox, ChatRoom, SourceChatModal, type RoomReturn } from './src/ChatScreen';
import { BackLayers, BackScope } from './src/backLayers';
import { WishHome } from './src/WishHome';
import { WishScreen } from './src/WishScreen';
import { AccountSecurityScreen } from './src/AccountSecurityScreen';
import { MyListingsScreen } from './src/MyListingsScreen';
import { TERMS_ACK_KEY, TERMS_VERSION, TermsAgreement } from './src/TermsAgreement';
import { AuthScreen } from './src/AuthScreen';
import { admitLogin, recoveryLink, RecoveryLink } from './src/authFlow';
import { createAuthOperationGate, isCurrentAuthEpoch } from './src/authOperation';
import { PRODUCT_NOTICE_KEY, hasProductNoticeAck } from './src/productNotice';
import { ProductNoticeScreen } from './src/ProductNoticeScreen';
import { AccountDeletionScreen } from './src/AccountDeletionScreen';
import { nativeDeletionRecovery } from './src/nativeDeletionRecovery';
import { DELETION_STORAGE_ISSUE, restoreAfterDeletionCheck } from './src/deletionRecovery';
import type { DeletionJournal } from './src/accountDeletion';
import type { PublicListing } from './src/listingSearch';
import type { DiscoveryProduct } from './src/discoveryData';
import { TABS, TAB_IDS } from './src/navigation';
import { configureMapLogging } from './src/mapLogging';
import type { Tab } from './src/navigation';
import { iosColors, iosFloatingShadow, iosRadius, iosSpacing, iosType, minimumTapSize } from './src/iosTheme';
type User = SessionUser;
/** A tab left behind, with what to put back when returning to it (e.g. 探索's wish filter, a room that was open). */
type TabTrailEntry = { tab: Tab; restore?: () => void };

const TAB_ICONS: Record<Tab, { active: React.ComponentProps<typeof Ionicons>['name']; inactive: React.ComponentProps<typeof Ionicons>['name'] }> = {
  首頁: { active: 'sparkles', inactive: 'sparkles-outline' },
  願望: { active: 'heart', inactive: 'heart-outline' },
  探索: { active: 'map', inactive: 'map-outline' },
  社交: { active: 'chatbubble-ellipses', inactive: 'chatbubble-ellipses-outline' },
  我的: { active: 'person-circle', inactive: 'person-circle-outline' },
};

configureMapLogging();

export default function App() {
  registerVisualQaRuntimeApplicationId(Application.applicationId);
  // Expo statically inlines the public endpoint in the JS bundle. A debug
  // bundle can therefore use its isolated loopback API without rebuilding the
  // embedded native manifest. This is never a place for credentials; API and
  // session validators require HTTPS in every store build. The exact isolated
  // visual QA package and endpoint are separately checked in api.ts.
  const apiUrl = process.env.EXPO_PUBLIC_API_URL || Constants.expoConfig?.extra?.apiUrl as string | undefined;
  return <SafeAreaProvider><StatusBar style="dark" />{
    apiUrl ? <NativeApp key={apiUrl} apiUrl={apiUrl} /> : <SafeAreaView style={styles.screen}><Text style={styles.title}>Wishlist.ai</Text><Text style={styles.body}>尚未設定服務連線，請設定 EXPO_PUBLIC_API_URL 後重新建置。</Text></SafeAreaView>
  }</SafeAreaProvider>;
}

function NativeApp({ apiUrl }: { apiUrl: string }) {
  const [notificationSettingsOpen,setNotificationSettingsOpen]=useState(false);
  // Bumped when 通知設定 closes, so 探索 reads the gift setting again (its intro card hides once gift kinds are followed).
  const [giftWatchEpoch,setGiftWatchEpoch]=useState(0);
  const closeNotificationSettings=()=>{setNotificationSettingsOpen(false);setGiftWatchEpoch(n=>n+1);};
  const [activeSourceChat,setActiveSourceChat]=useState<SourceChatContext|null>(null);
  const [focusSource,setFocusSource]=useState<string|null>(null);
  const [focusGift,setFocusGift]=useState<string|null>(null);

  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [termsChecked, setTermsChecked] = useState(false), [termsAccepted, setTermsAccepted] = useState(false);
  useEffect(() => { let active = true; SecureStore.getItemAsync(TERMS_ACK_KEY).then(value => { if (active) setTermsAccepted(value === TERMS_VERSION); }).catch(() => undefined).finally(() => { if (active) setTermsChecked(true); }); return () => { active = false; }; }, []);
  const [booting, setBooting] = useState(true);
  const [noticeChecked, setNoticeChecked] = useState(false);
  const [noticeNeeded, setNoticeNeeded] = useState(true);
  const [tab, setTab] = useState<Tab>('首頁');
  const [authLink, setAuthLink] = useState<RecoveryLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sessionIssue, setSessionIssue] = useState<SessionIssue | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [composing, setComposing] = useState<'batch' | 'manual' | null>(null);
  // 進階模式 opened from 連續拍照刊登: leaving it goes back to 連續拍照刊登 (返回是回到上一步).
  const composerFromBatch = useRef(false);
  const [managingListings, setManagingListings] = useState(false);
  // On Android a page that opens later lies over a message shown before it, so what is said about a new listing waits
  // for 我的商品, which opens by itself at that moment.
  const saidOnListings = useRef<(() => void) | null>(null);
  const listingCloseRequest=useRef<(()=>void)|null>(null);
  const [activeRoom, setActiveRoom] = useState<string | null>(null);
  // 返回是回到上一步 (Hank 2026-12-03). Tabs stay mounted once opened, so going back finds them as they were. Every tab change is
  // remembered with what to put back, and Android back (or 探索's 返回 when it was opened from elsewhere) goes to the previous one.
  // Chat and 代問 rooms open over the screen the person is on instead of switching to 社交. Closing one returns to the room it was
  // opened from, else to the opener, whose restore reopens what it had to close first (iOS shows one modal at a time).
  const [visitedTabs, setVisitedTabs] = useState<Tab[]>(['首頁']);
  const tabTrail = useRef<TabTrailEntry[]>([]), exploreReturn = useRef<TabTrailEntry | null>(null);
  const roomTrail = useRef<{ room: string; back?: RoomReturn }[]>([]), chatRestore = useRef<(() => void) | null>(null);
  const [roomRestore, setRoomRestore] = useState<RoomReturn | null>(null);
  const [exploreWishId, setExploreWishId] = useState<number | undefined>(undefined);
  const [focusListing, setFocusListing] = useState<PublicListing | null>(null);
  const [focusProduct, setFocusProduct] = useState<DiscoveryProduct | null>(null);
  const [deletionOpen, setDeletionOpen] = useState(false);
  // 刪除帳號 opened from 我的 › 帳號安全: its 返回 goes back there after the session is read again.
  const deletionFromSecurity = useRef(false), [reopenSecurity, setReopenSecurity] = useState(false);
  const [deletionJournal, setDeletionJournal] = useState<DeletionJournal | null>(null);
  const [deletionProblem, setDeletionProblem] = useState('');
  const deletionActive = useRef(false);
  const accountOperation = useRef(createAuthOperationGate()).current;
  const authEpoch = useRef(0);
  const authRunning = useRef(false);
  const recoveryOperation = useRef(createAuthOperationGate()).current;
  const sessionEpoch = authEpoch.current;
  const api = useMemo(() => createApi(apiUrl, () => token, __DEV__), [apiUrl, token]);
  const unreadCount=useNativeUnreadCount(api,token?user?.id:undefined);
  const notificationRuntime=useNativeNotifications(api,apiUrl,token?user?.id:undefined,activeRoom,target=>{setNotificationSettingsOpen(false);
    // A new gift: 探索 shows 贈物專區 of its kind, with the product itself on top when it can still be opened.
    // Back from it returns to the tab, and the room, that were on screen.
    if(target.kind==='gift'){const room=activeRoom,source=activeSourceChat,wish=exploreWishId;setActiveRoom(null);setActiveSourceChat(null);setExploreWishId(undefined);setFocusListing(null);setFocusGift(target.type);setFocusProduct(target.product);
      exploreReturn.current=goTab('探索',()=>{setExploreWishId(wish);if(room)openRoom(room);else if(source)openSourceChat(source);});return;}
    // A chat or 代問 opens over the screen on now; back returns there, or to the room that was open.
    if(target.kind==='chat'){if(activeRoom&&activeRoom!==target.roomId){roomTrail.current=[...roomTrail.current,{room:activeRoom}];setRoomRestore(null);setActiveRoom(target.roomId);}else if(!activeRoom)openRoom(target.roomId);}
    else openSourceChat(target.context);});
  useEffect(()=>{if(token&&unreadCount!==null)void Notifications.setBadgeCountAsync(unreadCount).catch(()=>undefined);},[token,unreadCount]);

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(PRODUCT_NOTICE_KEY).then(saved => {
      if (active) { setNoticeNeeded(!hasProductNoticeAck(saved, apiUrl, __DEV__)); setNoticeChecked(true); }
    }).catch(() => { if (active) { setNoticeNeeded(true); setNoticeChecked(true); } });
    return () => { active = false; };
  }, [apiUrl]);

  useEffect(() => {
    let active = true;
    void (async () => {
      // Recovery BEFORE ordinary restore, which deletes a stale JWT on 401.
      // Never admit another account while an irreversible operation is unknown.
      const checked = await restoreAfterDeletionCheck(() => nativeDeletionRecovery(apiUrl).then(recovery => recovery.read()), () => restoreSession(apiUrl, {
        get: () => SecureStore.getItemAsync(SESSION_KEY), remove: () => SecureStore.deleteItemAsync(SESSION_KEY),
      }, saved => createApi(apiUrl, () => saved, __DEV__)('/users/me'), __DEV__));
      if (!active) return;
      if (checked.kind === 'deletion') { deletionActive.current = true; setDeletionJournal(checked.journal); setBooting(false); return; }
      if (checked.kind === 'deletion-storage-unavailable') { deletionActive.current = true; setDeletionProblem(DELETION_STORAGE_ISSUE); setBooting(false); return; }
      deletionActive.current = false;
      const result = checked.session;
      if (active) {
        if (result.kind === 'authenticated') { authEpoch.current++; setToken(result.token); setUser(result.user); }
        else if (result.kind !== 'anonymous') {
          setSessionIssue(result.kind); setError(sessionIssueMessage(result.kind));
          // A sign-in that ended while the App was closed still had this phone registered for its notices: release it
          // here as signing out does, so a signed-out phone stops showing that account's chats (no account yet, so no request).
          if (sessionEndedOnDevice(result.kind)) void notificationRuntime.disconnect().catch(() => undefined);
        }
        setBooting(false);
      }
    })();
    return () => { active = false; };
  }, [apiUrl, restoreAttempt]);

  async function authenticate(value: unknown) {
    if (authRunning.current || deletionActive.current) throw new Error('Authentication already running or deletion unresolved');
    authRunning.current = true;
    setBusy(true); setError('');
    try {
      const result = await admitLogin(value, apiUrl, saved => createApi(apiUrl, () => saved, __DEV__)('/users/me'), encoded => SecureStore.setItemAsync(SESSION_KEY, encoded, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }), __DEV__);
      authEpoch.current++; setActiveRoom(null); setActiveSourceChat(null);setFocusSource(null);setFocusGift(null); setComposing(null); setManagingListings(false); setExploreWishId(undefined); setFocusListing(null); setTab('首頁'); forgetNavigation();
      setToken(result.token); setUser(result.user); setSessionIssue(null);
      setAuthLink(current => current === authLink ? null : current);
    }
    finally { authRunning.current = false; setBusy(false); }
  }

  async function logout(revokedMessage?: string) {
    if (authRunning.current || deletionActive.current) return;
    authRunning.current = true; setBusy(true);
    authEpoch.current++;
    let pushDisconnectUnconfirmed=false;try{await notificationRuntime.disconnect();}catch{pushDisconnectUnconfirmed=true;}
    setNotificationSettingsOpen(false);
    if (revokedMessage) {
      setToken(null); setUser(null); setActiveRoom(null); setActiveSourceChat(null);setFocusSource(null);setFocusGift(null); setComposing(null); setManagingListings(false); setExploreWishId(undefined); setFocusListing(null); setTab('首頁'); forgetNavigation();
      setError(revokedMessage); setSessionIssue('expired');
    }
    try {
      await SecureStore.deleteItemAsync(SESSION_KEY);
      setToken(null); setUser(null); setActiveRoom(null); setActiveSourceChat(null);setFocusSource(null);setFocusGift(null); setComposing(null); setManagingListings(false); setExploreWishId(undefined); setFocusListing(null); setTab('首頁'); forgetNavigation();
      setError((revokedMessage??'')+(pushDisconnectUnconfirmed?'\n此裝置推播停用尚未確認，請先在系統設定關閉Wishlist通知。':'')); setSessionIssue(revokedMessage ? 'expired' : null); setBusy(false);
    } catch {
      if (revokedMessage) { setSessionIssue('expired-storage-unavailable'); setError(revokedMessage + '\n' + sessionIssueMessage('expired-storage-unavailable')); }
      else Alert.alert('無法登出', '請稍後重試。');
    } finally { authRunning.current = false; setBusy(false); }
  }

  useEffect(() => {
    let active = true;
    function receive(url: string | null) {
      if (!active || !url) return;
      const parsed = recoveryLink(url, apiUrl, __DEV__);
      if (parsed) setAuthLink(parsed);
    }
    void Linking.getInitialURL().then(receive).catch(() => { /* Never log incoming credential links. */ });
    const subscription = Linking.addEventListener('url', event => receive(event.url));
    return () => { active = false; subscription.remove(); };
  }, [apiUrl]);

  async function resetConfirmed() {
    if (!token || !isCurrentAuthEpoch(sessionEpoch, authEpoch.current)) return;
    try { await api('/users/me'); }
    catch (failure) { if (isCurrentAuthEpoch(sessionEpoch, authEpoch.current) && failure instanceof ApiError && failure.status === 401) await logout('密碼已重設，請以新密碼重新登入。'); }
  }

  function closeRecovery() {
    if (recoveryOperation.isRunning()) {
      Alert.alert('正在確認操作結果', '請等候回覆後再關閉；返回不會取消已送出的驗證或密碼重設。');
      return;
    }
    setAuthLink(null);
  }

  useEffect(() => {
    if (!token || !user || deletionOpen || deletionJournal || deletionProblem) return;
    let active = true, checking = false; const epoch = authEpoch.current, userId = user.id;
    async function check() {
      if (!active || checking || deletionActive.current || AppState.currentState !== 'active') return;
      checking = true;
      try {
        const profile = parseSessionUser(await api('/users/me'));
        if (active && !deletionActive.current && authEpoch.current === epoch && profile.id !== userId) await logout('帳號資料不一致，請重新登入以確認裝置帳號。');
      } catch (failure) {
        if (active && !deletionActive.current && authEpoch.current === epoch && failure instanceof ApiError && failure.status === 401) await logout('登入已失效，請重新登入。');
      } finally { checking = false; }
    }
    void check(); const timer = setInterval(() => void check(), 60000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
    return () => { active = false; clearInterval(timer); subscription.remove(); };
  }, [api, token, user?.id, deletionOpen, deletionJournal, deletionProblem]);

  function goTab(next: Tab, restore?: () => void) {
    if (next === tab) return null;
    const entry: TabTrailEntry = { tab, restore };
    tabTrail.current = [...tabTrail.current.slice(-19), entry]; setVisitedTabs(v => v.includes(next) ? v : [...v, next]); setTab(next);
    return entry;
  }
  function backTab() {
    const entry = tabTrail.current.pop(); if (!entry) return false;
    if (exploreReturn.current === entry) exploreReturn.current = null;
    setVisitedTabs(v => v.includes(entry.tab) ? v : [...v, entry.tab]); setTab(entry.tab); entry.restore?.(); return true;
  }
  /** 探索 opened from another tab for a product or a wish; its 返回 goes back there, while nothing has changed tabs since. */
  function exploreFrom() { const wish = exploreWishId; exploreReturn.current = goTab('探索', () => setExploreWishId(wish)); }
  function returnFromExplore() { const entry = exploreReturn.current; exploreReturn.current = null; if (entry && tabTrail.current[tabTrail.current.length - 1] === entry) backTab(); }
  function openRoom(id: string, restore?: () => void) { roomTrail.current = []; chatRestore.current = restore ?? null; setRoomRestore(null); setActiveSourceChat(null); setActiveRoom(id); }
  function openRoomFromRoom(id: string, back?: RoomReturn) { if (activeRoom && activeRoom !== id) roomTrail.current = [...roomTrail.current, { room: activeRoom, back }]; setRoomRestore(null); setActiveRoom(id); }
  function closeRoom() {
    const previous = roomTrail.current.pop(); if (previous) { setRoomRestore(previous.back ?? null); setActiveRoom(previous.room); return; }
    setActiveRoom(null); const restore = chatRestore.current; chatRestore.current = null; restore?.();
  }
  function openSourceChat(context: SourceChatContext, restore?: () => void) { roomTrail.current = []; chatRestore.current = restore ?? null; setActiveRoom(null); setActiveSourceChat(context); }
  function closeSourceChat() { setActiveSourceChat(null); const restore = chatRestore.current; chatRestore.current = null; restore?.(); }
  function forgetNavigation() { tabTrail.current = []; exploreReturn.current = null; roomTrail.current = []; chatRestore.current = null; setVisitedTabs(['首頁']); }
  function erasePrivateViews() {
    authEpoch.current++; setToken(null); setUser(null); setActiveRoom(null); setActiveSourceChat(null);setFocusSource(null);setFocusGift(null); setComposing(null); setManagingListings(false); setExploreWishId(undefined); setFocusListing(null); setAuthLink(null); setTab('首頁'); forgetNavigation();
  }
  function openDeletion() {
    if (authRunning.current || recoveryOperation.isRunning() || accountOperation.isRunning() || deletionActive.current) { Alert.alert('帳號操作尚未結束', '請先確認目前操作結果。'); return; }
    deletionActive.current = true; deletionFromSecurity.current = true; setComposing(null); setAuthLink(null); setDeletionOpen(true);
  }
  function exitDeletion(cancelled?: boolean) {
    const backToSecurity = !!cancelled && deletionFromSecurity.current; deletionFromSecurity.current = false;
    deletionActive.current = false; setDeletionOpen(false); setDeletionJournal(null); setDeletionProblem('');
    erasePrivateViews(); if (backToSecurity) { setTab('我的'); setVisitedTabs(['首頁', '我的']); setReopenSecurity(true); } setBooting(true); setRestoreAttempt(n => n + 1);
  }

  const pane = (name: Tab, node: React.ReactNode) => visitedTabs.includes(name) || tab === name
    ? <View key={name} style={[styles.pane, tab !== name && styles.hiddenPane]}><BackScope name={name}>{node}</BackScope></View> : null;
  if (!noticeChecked) return <SafeAreaView style={styles.center}><ActivityIndicator accessibilityLabel="載入改版說明中" /><Text style={styles.body}>正在載入…</Text></SafeAreaView>;
  if (noticeNeeded) return <SafeAreaView style={styles.screen}><ProductNoticeScreen apiUrl={apiUrl} onContinue={() => setNoticeNeeded(false)} /></SafeAreaView>;
  if (booting) return <SafeAreaView style={styles.center}><ActivityIndicator accessibilityLabel="恢復登入中" /><Text style={styles.body}>正在載入…</Text></SafeAreaView>;
  if (deletionProblem) return <SafeAreaView style={styles.screen}><Text style={styles.title}>刪除恢復資料尚未確認</Text><Text accessibilityRole="alert" style={styles.body}>{deletionProblem}</Text><Pressable accessibilityRole="button" style={styles.button} onPress={() => { setDeletionProblem(''); setBooting(true); setRestoreAttempt(n => n + 1); }}><Text style={styles.buttonText}>重新讀取安全儲存</Text></Pressable></SafeAreaView>;
  if (deletionJournal || deletionOpen) return <SafeAreaView style={styles.screen}><AccountDeletionScreen apiUrl={apiUrl} userId={user?.id} token={token ?? undefined} initialJournal={deletionJournal} onPrepared={setDeletionJournal} onErased={erasePrivateViews} onExit={exitDeletion} /></SafeAreaView>;
  if (user && (!termsChecked || !termsAccepted)) return <SafeAreaView style={styles.screen}>{termsChecked ? <TermsAgreement apiUrl={apiUrl} onAccept={() => setTermsAccepted(true)} onDecline={() => setDeletionOpen(true)} /> : <ActivityIndicator />}</SafeAreaView>;
  if (!user) return <SafeAreaView style={styles.screen}><GuestEntryScreen onCloseRecovery={closeRecovery} onTermsAccepted={() => setTermsAccepted(true)} apiUrl={apiUrl} initialLink={authLink} externalBusy={busy} externalIssue={error} onAuthenticated={authenticate} onRetryRestore={sessionIssue ? () => { setError(''); setSessionIssue(null); setBooting(true); setRestoreAttempt(n => n + 1); } : undefined} /></SafeAreaView>;

  return <ProductInterestProvider read={api} apiUrl={apiUrl} userId={user.id}><BackLayers scope={tab} fallback={backTab}><SafeAreaView style={styles.screen}>
    {tab !== '探索' && <View style={styles.header}>
      <View style={styles.brandLockup}><View style={styles.appMark}><Ionicons name="sparkles" color={iosColors.white} size={17} /></View><View style={styles.brandWords}><Text numberOfLines={1} style={styles.brand}>Wishlist.ai</Text><Text style={styles.eyebrow}>願望市集</Text></View></View>
      <View style={styles.profilePill}><Ionicons name="person" color={iosColors.secondaryLabel} size={14} /><Text numberOfLines={1} style={styles.profileName}>{user.name || '我的願望'}</Text></View>
    </View>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <View style={styles.panes}>
    {pane('首頁', <WishHome key={user.id} api={api} apiUrl={apiUrl} userId={user.id} onOpenProduct={product => { exploreFrom(); setExploreWishId(product.match?.wishItemId); setFocusListing(null); setFocusProduct(product); }} onExplore={wishId => { exploreFrom(); setExploreWishId(wishId); setFocusListing(null); setFocusProduct(null); }} onWishes={() => goTab('願望')} />)}
    {pane('願望', <WishScreen key={user.id} api={api} apiUrl={apiUrl} userId={user.id} onExplore={id => { exploreFrom(); setExploreWishId(id); setFocusListing(null); }} />)}
    {pane('探索', <ExploreScreen key={user.id} visible={tab === '探索'} api={api} apiUrl={apiUrl} userId={user.id} initialSourceId={focusSource} onInitialSourceHandled={()=>setFocusSource(null)} initialListing={focusListing} onInitialListingHandled={() => setFocusListing(null)} initialProduct={focusProduct} onInitialProductHandled={() => setFocusProduct(null)} initialGiftType={focusGift} onInitialGiftTypeHandled={()=>setFocusGift(null)} onGiftWatch={()=>setNotificationSettingsOpen(true)} giftWatchEpoch={giftWatchEpoch} wishItemId={exploreWishId} onClearWish={() => setExploreWishId(undefined)} returnLabel={tab === '探索' && exploreReturn.current ? '返回' + exploreReturn.current.tab : undefined} onReturn={returnFromExplore} onOpenChat={openRoom} onOpenSourceChat={openSourceChat} />)}
    {pane('社交', <ChatInbox api={api} apiUrl={apiUrl} token={token ?? ''} userId={user.id} visible={tab === '社交'} activeRoom={activeRoom} onRoomChange={id => { if (id) openRoom(id); else closeRoom(); }} activeSourceChat={activeSourceChat} onSourceChatChange={context => { if (context) openSourceChat(context); else closeSourceChat(); }} />)}
    {pane('我的', <AccountSecurityScreen key={user.id} api={api} operationGate={accountOperation} onDelete={openDeletion} onNotifications={()=>setNotificationSettingsOpen(true)} onPublish={() => setComposing('batch')} onManage={() => setManagingListings(true)} onLogout={() => void logout()} onRevoked={logout} reopenSecurity={reopenSecurity} onSecurityReopened={() => setReopenSecurity(false)} />)}
    </View>
    <View style={styles.tabs}>{TABS.map(item => {
      const selected = item === tab;
      return <Pressable key={item} testID={TAB_IDS[item]} accessibilityLabel={item} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => { goTab(item); }} style={({ pressed }) => [styles.tab, pressed && styles.tabPressed]}>
        <View style={{position:'relative'}}><Ionicons name={selected ? TAB_ICONS[item].active : TAB_ICONS[item].inactive} size={23} color={selected ? iosColors.tint : iosColors.secondaryLabel} />{item==='社交'&&unreadCount!==null&&unreadCount>0&&<View style={{position:'absolute',right:-18,top:-8,minWidth:20,minHeight:20,paddingHorizontal:5,borderRadius:10,backgroundColor:'#B91C1C',alignItems:'center',justifyContent:'center'}}><Text style={{fontSize:12,color:iosColors.white,fontWeight:'700'}}>{unreadCount>99?'99+':unreadCount}</Text></View>}</View>
        <Text style={selected ? styles.activeTab : styles.inactiveTab}>{item}</Text>
      </Pressable>;
    })}</View>
    {!!activeRoom && <ChatRoom key={activeRoom} api={api} apiUrl={apiUrl} token={token ?? ''} userId={user.id} roomId={activeRoom} returning={roomRestore} onOpenRoom={openRoomFromRoom} onClose={closeRoom} />}
    {!!activeSourceChat && <SourceChatModal key={String(user.id) + activeSourceChat.id} api={api} apiUrl={apiUrl} userId={user.id} context={activeSourceChat} backLabel={chatRestore.current ? undefined : '返回'} onClose={closeSourceChat} />}
    {composing === 'batch' && token && <ListingBatchComposer api={api} apiUrl={apiUrl} userId={user.id} token={token} onClose={() => setComposing(null)} onAdvanced={() => { composerFromBatch.current = true; setComposing('manual'); }} onPublished={count => { setComposing(null); setExploreWishId(undefined); setFocusListing(null); setTab('我的'); setManagingListings(true); saidOnListings.current = () => Alert.alert('商品已刊登', `已確認 ${count} 件商品。可在我的商品分享連結，或手動同意本次地圖顯示。`, [{ text: '稍後', style: 'cancel' }, { text: '查看我的商品', onPress: () => { setTab('我的'); setManagingListings(true); } }]); }} />}
    {notificationSettingsOpen&&<SafeAreaModal visible animationType="slide" onRequestClose={closeNotificationSettings} contentStyle={styles.screen}><NotificationSettingsScreen api={api} apiUrl={apiUrl} userId={user.id} runtime={notificationRuntime} backLabel={tab === '探索' ? '返回探索' : undefined} onClose={closeNotificationSettings}/></SafeAreaModal>}
    {composing === 'manual' && <ListingComposer api={api} apiUrl={apiUrl} userId={user.id} onClose={() => { const back = composerFromBatch.current; composerFromBatch.current = false; setComposing(back ? 'batch' : null); }} onSaved={status => { composerFromBatch.current = false; setComposing(null); if (['ACTIVE', 'RESERVED'].includes(status)) { setExploreWishId(undefined); setFocusListing(null); setTab('我的'); setManagingListings(true); } const say = () => Alert.alert(status === 'DRAFT' ? '草稿已儲存' : ['ACTIVE', 'RESERVED'].includes(status) ? '已確認商品刊登' : '已確認上次商品紀錄', status === 'DRAFT' ? '商品尚未公開。' : ['ACTIVE', 'RESERVED'].includes(status) ? '可在我的商品分享連結，或手動同意本次地圖顯示。' : '商品目前已停止公開刊登。', [{ text: '稍後', style: 'cancel' }, { text: '查看我的商品', onPress: () => { setTab('我的'); setManagingListings(true); } }]); if (['ACTIVE', 'RESERVED'].includes(status)) saidOnListings.current = say; else say(); }} />}
    {managingListings && token && <AppModal visible animationType="slide" onShow={() => { const say = saidOnListings.current; saidOnListings.current = null; say?.(); }} onRequestClose={() => listingCloseRequest.current?.()}><SafeAreaProvider><MyListingsScreen key={user.id} api={api} apiUrl={apiUrl} userId={user.id} token={token} closeRequestRef={listingCloseRequest} onClose={() => setManagingListings(false)} /></SafeAreaProvider></AppModal>}
    {!!authLink && <AppModal visible animationType="slide" onRequestClose={closeRecovery}><SafeAreaView style={styles.screen}><AuthScreen onTermsAccepted={() => setTermsAccepted(true)} apiUrl={apiUrl} initialLink={authLink} operationGate={recoveryOperation} onAuthenticated={authenticate} onClose={closeRecovery} onResetConfirmed={resetConfirmed} /></SafeAreaView></AppModal>}
  </SafeAreaView></BackLayers></ProductInterestProvider>;
}

const styles = StyleSheet.create({
  panes: { flex: 1 }, pane: { flex: 1 }, hiddenPane: { display: 'none' },
  screen: { flex: 1, backgroundColor: iosColors.background }, flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: iosSpacing.md, backgroundColor: iosColors.background },
  login: { padding: 28, paddingTop: 64, gap: 20 }, content: { padding: 24, gap: 20 },
  header: { minHeight: 60, paddingHorizontal: iosSpacing.lg, paddingVertical: iosSpacing.xs, flexDirection: 'row', flexWrap: 'wrap', columnGap: iosSpacing.sm, rowGap: iosSpacing.xxs, alignItems: 'center', justifyContent: 'space-between' },
  brandLockup: { flexDirection: 'row', alignItems: 'center', gap: iosSpacing.sm, flexShrink: 1, minWidth: 0 },
  brandWords: { flexShrink: 1, minWidth: 0 },
  appMark: { width: 34, height: 34, borderRadius: iosRadius.small, backgroundColor: iosColors.tint, alignItems: 'center', justifyContent: 'center' },
  brand: { ...iosType.headline, color: iosColors.label }, title: { ...iosType.largeTitle, color: iosColors.label },
  eyebrow: { ...iosType.caption, letterSpacing: 0.4, color: iosColors.secondaryLabel },
  profilePill: { maxWidth: '42%', minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, borderRadius: iosRadius.pill, backgroundColor: iosColors.surface },
  profileName: { ...iosType.footnote, color: iosColors.secondaryLabel, flexShrink: 1 },
  body: { ...iosType.body, color: iosColors.label }, muted: { ...iosType.subheadline, color: iosColors.secondaryLabel },
  input: { minHeight: 52, backgroundColor: iosColors.surface, borderColor: iosColors.separator, borderWidth: StyleSheet.hairlineWidth, borderRadius: iosRadius.control, padding: iosSpacing.md, fontSize: 17, color: iosColors.label },
  button: { minHeight: 52, borderRadius: iosRadius.control, backgroundColor: iosColors.tint, alignItems: 'center', justifyContent: 'center', padding: iosSpacing.sm },
  buttonText: { color: iosColors.white, ...iosType.headline }, disabled: { opacity: 0.45 }, error: { ...iosType.subheadline, color: iosColors.danger, padding: iosSpacing.md },
  card: { backgroundColor: iosColors.surface, padding: iosSpacing.lg, borderRadius: iosRadius.card, gap: iosSpacing.sm }, cardTitle: { ...iosType.headline, color: iosColors.label },
  tabs: { flexDirection: 'row', minHeight: 64, paddingTop: 6, paddingHorizontal: iosSpacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, backgroundColor: 'rgba(255,255,255,0.97)', ...iosFloatingShadow },
  tab: { flex: 1, minHeight: minimumTapSize, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: iosRadius.control },
  tabPressed: { backgroundColor: iosColors.surfaceSecondary },
  activeTab: { color: iosColors.tint, fontSize: 11.5, lineHeight: 13, fontWeight: '700' }, inactiveTab: { color: iosColors.secondaryLabel, fontSize: 11.5, lineHeight: 13, fontWeight: '600' },
  mapNotice: { position: 'absolute', top: 12, left: 12, right: 12, backgroundColor: iosColors.surface, padding: 12, borderRadius: iosRadius.control },
});
