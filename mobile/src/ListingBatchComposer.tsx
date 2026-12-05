import {batchRemovalJournal,parseBatchRemoval,readBatchRemoval,sendBatchRemoval,type BatchRemovalResult} from './batchDraftRemoval';
import { ListingLocationPicker } from './ListingLocationPicker';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, ImageRef, SaveFormat } from 'expo-image-manipulator';
import { ApiError, createApi } from './api';
import { aiNoticeText, aiQueueText, photoAiFailedText, type AiQueue } from './aiQueueCopy';
import { useAiStatus } from './useAiStatus';
import { confirmedBatchCandidates, parseListingAiState, polledReviewStateAfterAi, restoreBatchCaptureOrder, reviewStateAfterAi, type ListingAiDraft, type ListingAiField, type ListingAiState, type ListingAiTouched } from './listingAiDraft';
import { buildListingBody, CATEGORIES, emptyListingForm, firstListingPublishIssue, ListingFormError, parsePhotoRecord, type ListingForm, type PhotoRecord, uuid } from './listingForm';
import { pendingRequestKey, privatePendingStore } from './nativePendingStore';
import { jpegPhotoUploadForm } from './photoUploadForm';
import { uploadPhotoRecord } from './photoUploadRecovery';
import { captureCameraSequence } from './listingCaptureFlow';
import { listPrivateCaptures, preservePrivateCapture, releasePrivateCapture } from './privateCaptureStore';
import { loadPrivateMediaPages, reconcilePrivateBatchCaptures } from './listingCaptureRecovery';
import { iosColors, iosRadius, iosShadow, iosSpacing, iosType, minimumTapSize } from './iosTheme';
import { parseSellerDraft, restoreSellerForm, sellerDraftFromCard, SellerDraftSync } from './listingSellerDraft';
import { PrivateListingPhoto } from './PrivateListingPhoto';
import { ListingExpiryPicker } from './ListingExpiryPicker';
import { MarketingAssistant } from './MarketingAssistant';
import { chooseCondition, conditionChoice, giftPrice, GIFT_CHOICE_LABEL, GIFT_PRICE_TEXT, type ConditionChoice } from '../shared/listingGiftChoice';

type Card = { key: string; clientListingId: string; uri: string; local: boolean; record?: PhotoRecord;
  ai: ListingAiState['status']; draft: ListingAiDraft | null; queue: AiQueue | null; aiRetryLimit?: boolean; form: ListingForm; touched: ListingAiTouched; error: string; confirmed: boolean; published: boolean };
const MAX_ITEMS = 12;
const initialCard = (key: string, uri: string, local: boolean, record?: PhotoRecord): Card => ({ key,
  clientListingId: Crypto.randomUUID(), uri, local, record, ai: 'SKIPPED', draft: null, queue: null,
  form: { ...emptyListingForm }, touched: {}, error: '', confirmed: false, published: false });
const applyAi = (card: Card, state: ListingAiState): Card => {
  return { ...card, ...reviewStateAfterAi(card, state), error: '' };
};
const itemForm = (card: Card, shared: ListingForm): ListingForm => ({ ...card.form,
  county: shared.county, district: shared.district, latitude: shared.latitude, longitude: shared.longitude,
  meetup: shared.meetup, shipping: shared.shipping, negotiable: shared.negotiable, consent: shared.consent, expiryDate: shared.expiryDate });
export function ListingBatchComposer({ api, apiUrl, userId, token, onClose, onAdvanced, onPublished }: {
  api: ReturnType<typeof createApi>; apiUrl: string; userId: number; token: string;
  onClose: () => void; onAdvanced: () => void; onPublished: (count: number) => void;
}) {
  const {width,fontScale}=useWindowDimensions();
  const stackedControls=fontScale>=1.3||width<350;
  const [leaving, setLeaving] = useState(false);
  const exitAction = useRef<(() => void) | null>(null);
  function afterDismiss(action: () => void) { if (Platform.OS === 'ios') { exitAction.current = action; setLeaving(true); } else action(); }
  const [cards, setCards] = useState<Card[]>([]);
  const [legacyPhotos, setLegacyPhotos] = useState<PhotoRecord[]>([]);
  const [legacyRecoveryError, setLegacyRecoveryError] = useState(false);
  const [shared, setShared] = useState<ListingForm>({ ...emptyListingForm });
  const [busy, setBusy] = useState(false), [ready, setReady] = useState(false), [error, setError] = useState('');
  const [captureProgress, setCaptureProgress] = useState('');
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  // Read once for the screen: the photo AI notice at the top and every card's marketing assistant.
  const aiStatus = useAiStatus(api);
  // Taking photos waits for the AI status only where AI reads the photos; without AI for this account there is nothing to wait for.
  const aiStatusPending = aiAvailable !== false && !aiStatus.loaded;
  const aiAvailableRef = useRef<boolean | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [removalRaw,setRemovalRaw]=useState<string|null>(null),[removalKnown,setRemovalKnown]=useState<BatchRemovalResult|null>(null),[removalNotice,setRemovalNotice]=useState(''),[reloadNonce,setReloadNonce]=useState(0);
  const removalRef=useRef<string|null>(null),removalKey=useRef<string|null>(null),scopeEpoch=useRef(0);
  const [expiryPicker, setExpiryPicker] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const [mapTouch, setMapTouch] = useState(false);   // a finger on the place map stops this screen scrolling (Android)
  const offsets = useRef<Record<string, number>>({});
  const flashTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const [fieldIssue, setFieldIssue] = useState<{ key: string; message: string } | null>(null);
  const keyRef = useRef<string | null>(null), polling = useRef(false), active = useRef(true), busyRef = useRef(false);
  const sellerSync = useRef<SellerDraftSync | null>(null);
  const changeShared = <K extends keyof ListingForm>(key: K, value: ListingForm[K]) => {
    setShared(old => ({ ...old, [key]: value }));
    setCards(old => old.map(card => ({ ...card, confirmed: false })));
    setFieldIssue(null);
  };
  const changeCard = <K extends ListingAiField>(key: string, field: K, value: ListingForm[K]) => {
    setCards(old => old.map(card => card.key === key ? { ...card, touched: { ...card.touched, [field]: true },
      form: { ...card.form, [field]: value }, confirmed: false, error: '' } : card));
    setFieldIssue(null);
  };
  // 新舊狀態的「贈物」選項（Hank 2026-12-05）：選了售價變 0（算賣家改過，AI 的建議價不會蓋掉），換回二手或新品時售價清空重填。
  const chooseCardCondition = (key: string, value: ConditionChoice) => {
    setCards(old => old.map(card => card.key === key ? { ...card, touched: { ...card.touched, condition: true, price: true },
      form: chooseCondition(card.form, value), confirmed: false, error: '' } : card));
    setFieldIssue(null);
  };
  useEffect(() => () => flashTimers.current.forEach(clearTimeout), []);
  function showFieldIssue(card: Card, field: string, message: string) {
    const sharedField = ['location', 'delivery', 'consent', 'expiryDate'].includes(field);
    const key = sharedField ? `shared:${field}` : `${card.key}:${field}`;
    setFieldIssue({ key, message });
    flashTimers.current.forEach(clearTimeout);
    flashTimers.current = [];
    for (let step = 0; step < 6; step++) flashTimers.current.push(setTimeout(() => setHighlightKey(step % 2 === 0 ? key : null), step * 240));
    flashTimers.current.push(setTimeout(() => setHighlightKey(null), 1500));
    const position = sharedField ? offsets.current[key] : (offsets.current[`card:${card.key}`] ?? 0) + (offsets.current[key] ?? 0);
    scrollRef.current?.scrollTo({ y: Math.max(0, position - 100), animated: true });
  }
  const issueText = (key: string) => fieldIssue?.key === key ? <Text accessibilityRole="alert" style={s.error}>{fieldIssue.message}</Text> : null;
  const begin = () => { if (busyRef.current) return false; busyRef.current = true; setBusy(true); setError(''); return true; };
  const end = () => { busyRef.current = false; setBusy(false); };

  useEffect(() => {
    active.current = true;++scopeEpoch.current;busyRef.current=false;setBusy(false);const epoch=scopeEpoch.current;
    removalRef.current=null;removalKey.current=null;setRemovalRaw(null);setRemovalKnown(null);setRemovalNotice('');
    let scopeActive = true;
    keyRef.current = null; setReady(false); setCards([]); setPending(null); setAiAvailable(null); aiAvailableRef.current = null;
    setLegacyPhotos([]); setLegacyRecoveryError(false); setError('');
    const sync = new SellerDraftSync(async (mediaId, expectedVersion, draft) => {
      const reply = await api<{ mediaId: string; version: number }>(`/listing-media/${mediaId}/seller-draft`,
        { method: 'PUT', body: JSON.stringify({ expectedVersion, draft }) });
      if (reply.mediaId !== mediaId) throw new Error('PRIVATE_DRAFT_BAD_ACK');
      return reply.version;
    }, failure => { if (scopeActive && active.current) setError(failure instanceof ApiError && failure.code === 'SELLER_DRAFT_CONFLICT'
      ? '這件商品已在其他裝置更新；目前編輯尚未儲存，請勿直接離開，先確認內容。'
      : '商品編輯尚未安全儲存；請保持此畫面並稍後重試。'); });
    sellerSync.current = sync;
    void (async () => {
      try {
        const key = await pendingRequestKey(apiUrl, userId, 'listing');
        const loadBatch = () => loadPrivateMediaPages(cursor => api<unknown>('/listing-media/unused?purpose=BATCH_ITEM' +
          (cursor ? `&cursor=${cursor}` : '')));
        const removeKey=await pendingRequestKey(apiUrl,userId,'listing-photo-remove');
        const [journal, loadedBatchItems, legacy, loadedCaptures, availability, storedRemoval] = await Promise.all([privatePendingStore.get(key),
          loadBatch(),
          api<{ items: unknown[] }>('/listing-media/unused?purpose=LEGACY_UNKNOWN').catch(() => null),
          listPrivateCaptures(apiUrl, userId),
          api<{ available: boolean }>('/listing-media/ai-availability').catch(() => null),privatePendingStore.get(removeKey)]);
        let batchItems=loadedBatchItems,localCaptures=loadedCaptures,restoredResult:BatchRemovalResult|null=null;
        if(storedRemoval){const op=await parseBatchRemoval(storedRemoval);try{restoredResult=await readBatchRemoval(api,storedRemoval,userId);}catch{/* Read only; never resend an unknown removal on restart. */}
          if(!scopeActive||epoch!==scopeEpoch.current)return;
          if(restoredResult?.state==='REMOVED'){await releasePrivateCapture(apiUrl,userId,op.captureKey);batchItems=batchItems.filter(v=>(v as {id?:unknown})?.id!==op.mediaId);localCaptures=localCaptures.filter(c=>c.clientUploadId!==op.captureKey);}
        }
        let olderPhotos: PhotoRecord[] = [], olderFailed = !legacy;
        try {
          if (legacy && !Array.isArray(legacy.items)) throw new Error('LEGACY_MEDIA_RESPONSE');
          olderPhotos = (legacy?.items ?? []).map(raw => parsePhotoRecord(raw, apiUrl, __DEV__));
        } catch { olderFailed = true; }
        // An upload can commit after the unused-list snapshot but before its
        // durable UUID lookup. Refresh that snapshot before discarding pixels.
        const captureRecovery = await reconcilePrivateBatchCaptures(batchItems, localCaptures,
          async clientUploadId => {
            const raw = await api<unknown>(`/listing-media/by-upload-id/${clientUploadId}`, { timeoutMs: 5000 });
            const record = parsePhotoRecord(raw, apiUrl, __DEV__);
            const row = raw as Record<string, unknown>;
            if (!(row.listingId === null || uuid(row.listingId)) ||
              !(row.wishItemId === null || typeof row.wishItemId === 'number' &&
                Number.isSafeInteger(row.wishItemId) && row.wishItemId > 0)) throw new Error('PHOTO_LINK_STATE_INVALID');
            return { ...record, linked: row.listingId !== null || row.wishItemId !== null };
          },
          loadBatch);
        const recovered = restoreBatchCaptureOrder(captureRecovery.items, captureRecovery.items.length).map(raw => {
          const record = parsePhotoRecord(raw, apiUrl, __DEV__);
          const row = raw as Record<string, unknown>;
          const state = parseListingAiState({ mediaId: record.id, status: row.aiDraftStatus, draft: row.aiDraft ?? null,
            aiDraftAttempts: row.aiDraftAttempts }, record.id);
          const restored = parseSellerDraft(row.sellerDraft ?? null);
          if (!Number.isSafeInteger(row.sellerDraftVersion) || (row.sellerDraftVersion as number) < 0) throw new Error('PRIVATE_DRAFT_BAD_VERSION');
          sync.hydrate(record.id, row.sellerDraftVersion as number, restored);
          const aiCard = applyAi(initialCard(record.id, record.imageUrl, false, record), state);
          return restored ? { ...aiCard, clientListingId: restored.clientListingId,
            form: restoreSellerForm(aiCard.form, restored, state.draft), touched: restored.touched } : aiCard;
        });
        const localCards = captureRecovery.retryCaptures.map(capture => ({
          ...initialCard(capture.clientUploadId, capture.uri, true),
          error: '照片仍在此裝置；雲端狀態未確認，請按「重新上傳照片」。',
        }));
        for (const clientUploadId of captureRecovery.releaseUploadIds)
          try { await releasePrivateCapture(apiUrl, userId, clientUploadId); } catch { /* retry cleanup on next open */ }
        if (scopeActive && active.current) { removalKey.current=removeKey;removalRef.current=storedRemoval;setRemovalRaw(storedRemoval);setRemovalKnown(restoredResult);setRemovalNotice(storedRemoval?restoredResult?.state==='REMOVED'?'原草稿移除已確認，請完成本機紀錄清理。':restoredResult?'原移除未套用；請結束這次操作後重新讀取草稿。':'草稿移除結果尚未確認，請查核原結果，不會自動重送。':'');keyRef.current = key; setPending(journal); setCards([...recovered, ...localCards]);
          const enabled = typeof availability?.available === 'boolean' ? availability.available : null;
          aiAvailableRef.current = enabled; setAiAvailable(enabled);
          setLegacyPhotos(olderPhotos); setLegacyRecoveryError(olderFailed);
          setReady(true); }
      } catch { if (scopeActive && active.current) setError('暫時無法安全恢復先前的商品照片或待確認刊登，請稍後重試。'); }
    })();
    return () => { scopeActive = false; active.current = false;scopeEpoch.current++; sync.dispose(); if (sellerSync.current === sync) sellerSync.current = null; };
  }, [api, apiUrl, userId,reloadNonce]);

  useEffect(() => {
    if (!ready || !sellerSync.current) return;
    for (const card of cards) if (card.record && !card.published)
      sellerSync.current.queue(card.record.id, sellerDraftFromCard(card));
  }, [cards, ready]);

  useEffect(() => {
    if (!ready || !cards.some(card => card.record && ['PENDING', 'PROCESSING'].includes(card.ai))) return;
    const timer = setInterval(() => {
      if (polling.current) return; polling.current = true;
      void (async () => {
        for (const card of cards.filter(c => c.record && ['PENDING', 'PROCESSING'].includes(c.ai))) {
          try {
            const raw = await api<unknown>(`/listing-media/${card.record!.id}/ai-draft`);
            const state = parseListingAiState(raw, card.record!.id);
            if (active.current) setCards(old => old.map(current => {
              if (current.key !== card.key) return current;
              const update = polledReviewStateAfterAi(current, state, busyRef.current||!!removalRef.current);
              return update ? { ...current, ...update, error: '' } : current;
            }));
          } catch { /* retain queue state; explicit retry remains available */ }
        }
      })().finally(() => { polling.current = false; });
    }, 3000);
    return () => clearInterval(timer);
  }, [ready, cards.map(card => `${card.key}:${card.ai}`).join(',')]);

  async function prepare(asset: ImagePicker.ImagePickerAsset) {
    const manipulator = ImageManipulator.manipulate(asset.uri); let rendered: ImageRef | undefined;
    try {
      if (Math.max(asset.width, asset.height) > 1600) manipulator.resize(asset.width >= asset.height ? { width: 1600 } : { height: 1600 });
      rendered = await manipulator.renderAsync();
      const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: false });
      const clientUploadId = Crypto.randomUUID();
      return initialCard(clientUploadId, await preservePrivateCapture(apiUrl, userId, clientUploadId, saved.uri), true);
    } finally { rendered?.release(); manipulator.release(); }
  }
  async function upload(card: Card) {
    let privatePhotoSaved = false, savedId: string | undefined;
    try {
      const form = jpegPhotoUploadForm(card.key, card.uri, 'listing-photo.jpg', 'BATCH_ITEM');
      const record = await uploadPhotoRecord(api, apiUrl, card.key, form, __DEV__);
      privatePhotoSaved = true; savedId = record.id;
      // Register the private draft before exposing the saved card to React's
      // effect, which queues seller edits as soon as `record` is present.
      if (!sellerSync.current?.has(record.id)) sellerSync.current?.hydrate(record.id, 0, null);
      setCards(old => old.map(current => current.key === card.key ? { ...current, record, uri: record.imageUrl, local: false } : current));
      try { await releasePrivateCapture(apiUrl, userId, card.key); } catch { /* reconcile the redundant local copy on next open */ }
      if (aiAvailableRef.current === false) return true;
      const state = parseListingAiState(await api<unknown>(`/listing-media/${record.id}/ai-draft`, { method: 'POST' }), record.id);
      setCards(old => old.map(current => current.key === card.key ? applyAi({ ...current, record, uri: record.imageUrl, local: false }, state) : current));
      return true;
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'LISTING_AI_UNAVAILABLE') {
        aiAvailableRef.current = false; setAiAvailable(false);
      }
      const unavailable = failure instanceof ApiError && failure.code === 'LISTING_AI_UNAVAILABLE';
      if (privatePhotoSaved && !unavailable && savedId && await confirmAiState(card.key, savedId, 'SKIPPED')) return true;
      const message = privatePhotoSaved
        ? unavailable
          ? 'AI 尚未對此帳號開放；照片已私密保存，可以自己填寫商品資料。'
          : '照片已私密保存，AI 辨識狀態待確認；可以按「重新辨識」或自己填寫。'
        : '照片上傳尚未確認；已停止連拍，請按「重新上傳照片」。';
      setCards(old => old.map(current => current.key === card.key ? { ...current, error: message, ai: 'FAILED' } : current));
      return privatePhotoSaved;
    }
  }
  async function select(camera: boolean) {
    if (!ready || pending || removalRef.current || !begin()) return;
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new ListingFormError('未授予相機權限；也可以批次選擇相簿照片。');
      let remaining = MAX_ITEMS - cards.filter(card => !card.published).length;
      if (remaining < 1) throw new ListingFormError('一次最多處理12件；請先確認目前商品。');
      if (camera) {
        const sequence = await captureCameraSequence(remaining, async () => {
          const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false });
          return result.canceled ? null : result.assets[0] ?? null;
        }, async (asset, position) => {
          const card = await prepare(asset);
          setCards(old => [...old, card]);
          setCaptureProgress(`正在私密儲存第 ${MAX_ITEMS - remaining + position} 件照片，完成後繼續拍照…`);
          const saved = await upload(card);
          setCaptureProgress('');
          return saved;
        });
        if (sequence.stopped === 'UNSAVED') setError('最新照片尚未確認已私密保存；連拍已暫停。請在商品卡片按「重新上傳照片」後再繼續。');
      } else {
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: remaining, quality: 1, exif: false });
        if (result.canceled) return;
        for (const [index, asset] of result.assets.slice(0, remaining).entries()) {
          const card = await prepare(asset);
          setCards(old => [...old, card]);
          setCaptureProgress(`正在私密儲存第 ${index + 1}／${Math.min(result.assets.length, remaining)} 件照片…`);
          if (!await upload(card)) {
            setError('這張照片尚未確認已私密保存；批次處理已暫停。請按「重新上傳照片」後再選擇其餘照片。');
            break;
          }
        }
      }
    } catch (failure) { setError(failure instanceof ListingFormError ? failure.message : '無法取得或處理照片，請稍後重試。'); }
    finally { setCaptureProgress(''); end(); }
  }
  async function retry(card: Card) {
    if (pending||removalRef.current||card.record && aiAvailableRef.current === false) return;
    if (!begin()) return;
    setCards(old => old.map(current => current.key === card.key ? { ...current, confirmed: false } : current));
    try {
      if (!card.record) await upload(card);
      else {
        const state = parseListingAiState(await api<unknown>(`/listing-media/${card.record.id}/ai-draft`, { method: 'POST' }), card.record.id);
        setCards(old => old.map(current => current.key === card.key ? applyAi(current, state) : current));
      }
    } catch (failure) {
      // The server allows three recognitions per photo; after that the button would do nothing, so it goes away.
      if (failure instanceof ApiError && failure.code === 'LISTING_AI_RETRY_LIMIT')
        setCards(old => old.map(current => current.key === card.key ? { ...current, aiRetryLimit: true,
          error: '這張照片已經辨識 3 次都沒有成功，請自己填寫商品資料。' } : current));
      else if (failure instanceof ApiError && failure.code === 'LISTING_AI_UNAVAILABLE') {
        aiAvailableRef.current = false; setAiAvailable(false);
        setCards(old => old.map(current => current.key === card.key ? { ...current, error: 'AI 尚未對此帳號開放；照片已私密保存，可以自己填寫商品資料。' } : current));
      } else if (card.record && !await confirmAiState(card.key, card.record.id, card.ai)) setError('辨識狀態待確認，照片仍保留在私人草稿。');
    } finally { end(); }
  }
  // A lost reply does not mean the request was not queued. Read the photo's AI state a few times; a change shows the
  // request arrived. Still unchanged after about ten seconds, it is sent once more (the server answers a photo that is
  // already queued unchanged, so this cannot queue it twice).
  async function confirmAiState(key: string, mediaId: string, before: ListingAiState['status']) {
    const show = (state: ListingAiState) => { if (active.current) setCards(old => old.map(current => current.key === key ? applyAi(current, state) : current)); };
    if (active.current) setCards(old => old.map(current => current.key === key ? { ...current, error: '正在確認辨識狀態…' } : current));
    try {
      for (const delay of [0, 3000, 7000]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        const state = parseListingAiState(await api<unknown>(`/listing-media/${mediaId}/ai-draft`), mediaId);
        if (state.status !== before) { show(state); return true; }
      }
      show(parseListingAiState(await api<unknown>(`/listing-media/${mediaId}/ai-draft`, { method: 'POST' }), mediaId));
      return true;
    } catch { return false; }
  }
  async function adoptLegacy(record: PhotoRecord) {
    if (!ready || pending || removalRef.current || cards.filter(card => !card.published).length >= MAX_ITEMS || !begin()) return;
    try {
      const adopted = await api<{ mediaId: string; capturePurpose: string }>(`/listing-media/${record.id}/capture-purpose`,
        { method: 'PUT', body: JSON.stringify({ capturePurpose: 'BATCH_ITEM' }) });
      if (adopted.mediaId !== record.id || adopted.capturePurpose !== 'BATCH_ITEM') throw new Error('BAD_ADOPTION_ACK');
      sellerSync.current?.hydrate(record.id, 0, null);
      setCards(old => [...old, initialCard(record.id, record.imageUrl, false, record)]);
      setLegacyPhotos(old => old.filter(photo => photo.id !== record.id));
      if (aiAvailableRef.current !== false) {
        const state = parseListingAiState(await api<unknown>(`/listing-media/${record.id}/ai-draft`, { method: 'POST' }), record.id);
        setCards(old => old.map(card => card.key === record.id ? applyAi(card, state) : card));
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'LISTING_AI_UNAVAILABLE') {
        aiAvailableRef.current = false; setAiAvailable(false);
      }
      setError(failure instanceof ApiError && failure.code === 'LISTING_AI_UNAVAILABLE'
        ? '舊照片已加入私人批次；AI 尚未開放，可以自己填寫商品資料。'
        : '舊照片加入狀態未確認；請重新開啟後檢查，避免重複操作。');
    } finally { end(); }
  }
  const removalCurrent=(epoch:number)=>active.current&&scopeEpoch.current===epoch;
  async function finishRemoval(raw:string,result:BatchRemovalResult,epoch:number){
    if(!removalCurrent(epoch))return;
    setRemovalKnown(result);const op=await parseBatchRemoval(raw);if(!removalCurrent(epoch))return;
    if(result.state==='REMOVED'){
      await releasePrivateCapture(apiUrl,userId,op.captureKey);if(!removalCurrent(epoch))return;
      sellerSync.current?.discard(op.mediaId);setCards(old=>old.filter(c=>c.key!==op.captureKey&&c.record?.id!==op.mediaId));
      setRemovalNotice(result.cleanupPending?'草稿與照片已移除；後台檔案清理中。':'草稿與照片已移除。');
      await privatePendingStore.clear(removalKey.current!,raw);if(!removalCurrent(epoch))return;
      const remaining=await privatePendingStore.get(removalKey.current!);if(!removalCurrent(epoch))return;
      removalRef.current=remaining;setRemovalRaw(remaining);if(remaining)setRemovalNotice('另一份移除紀錄仍待確認。');
    }else setRemovalNotice('原移除未套用：草稿已更新、正在生成或已使用。請結束這次操作並重新讀取，不會自動再次移除。');
  }
  async function recoverRemoval(retry=false,close=false){
    const raw=removalRef.current,key=removalKey.current;if(!raw||!key||!begin())return;const epoch=scopeEpoch.current;
    try{
      if(close){if(!removalKnown)throw Error('Unknown removal');await privatePendingStore.clear(key,raw);if(!removalCurrent(epoch))return;const left=await privatePendingStore.get(key);if(!removalCurrent(epoch))return;removalRef.current=left;setRemovalRaw(left);setRemovalKnown(null);if(left){setRemovalNotice('另一份移除紀錄仍待確認。');return;}setReloadNonce(n=>n+1);return;}
      const result=removalKnown??(retry?await sendBatchRemoval(api,raw,userId,()=>privatePendingStore.save(key,raw),()=>removalCurrent(epoch)):await readBatchRemoval(api,raw,userId));
      await finishRemoval(raw,result,epoch);
    }catch{if(removalCurrent(epoch))setRemovalNotice('草稿移除仍待確認；請查核原結果，照片不會被自動重新上傳。');}finally{if(removalCurrent(epoch))end();}
  }
  function askRemove(card:Card,index:number){
    if(busyRef.current||pending||removalRef.current)return;
    Alert.alert('移除這件草稿？',`將移除第 ${index+1} 件商品的私人照片、草稿與尚未使用的 AI 行銷圖，無法復原。已使用的生成額度不會退回。`,[
      {text:'保留草稿',style:'cancel'},{text:'移除草稿與照片',style:'destructive',onPress:()=>void remove(card)}]);
  }
  async function remove(card:Card){
    if(pending||removalRef.current||!begin())return;const epoch=scopeEpoch.current;let raw='';
    try{
      if(sellerSync.current&&!await sellerSync.current.flushAll())throw Error('Draft edits unsaved');
      if(!removalCurrent(epoch))return;
      if(!card.record){await releasePrivateCapture(apiUrl,userId,card.key);if(removalCurrent(epoch))setCards(old=>old.filter(c=>c.key!==card.key));return;}
      raw=await batchRemovalJournal(card.record.id,sellerSync.current!.version(card.record.id),Crypto.randomUUID(),card.key);if(!removalCurrent(epoch))return;
      const key=removalKey.current;if(!key)throw Error('Removal journal not ready');
      const result=await sendBatchRemoval(api,raw,userId,async()=>{await privatePendingStore.save(key,raw);if(removalCurrent(epoch)){removalRef.current=raw;setRemovalRaw(raw);setRemovalKnown(null);setRemovalNotice('正在移除草稿與照片…');}},()=>removalCurrent(epoch));
      await finishRemoval(raw,result,epoch);
    }catch{if(removalCurrent(epoch)){const message=removalRef.current?'移除結果尚未確認，請查核原回執；不會自動重送。':'草稿目前無法安全移除，內容仍保留，請稍後重試。';setCards(old=>old.map(c=>c.key===card.key?{...c,error:message}:c));setRemovalNotice(message);}}finally{if(removalCurrent(epoch))end();}
  }
  async function reconcile() {
    if (!pending || !keyRef.current || !begin()) return;
    try {
      const body = JSON.parse(pending) as { mediaIds?: string[] };
      const result = await api<{ id: string; status: string }>('/listings', { method: 'POST', body: pending });
      if (!uuid(result.id)) throw new Error('INVALID_RESPONSE');
      await privatePendingStore.clear(keyRef.current, pending);
      setPending(null);
      for (const card of cards) if (body.mediaIds?.includes(card.record?.id ?? '')) sellerSync.current?.discard(card.record!.id);
      setCards(old => old.map(card => body.mediaIds?.includes(card.record?.id ?? '') ? { ...card, published: true } : card));
      Alert.alert('已確認先前刊登', '同一筆操作已安全確認，不會重複建立商品。');
    } catch { setError('前次刊登結果仍未確認。請稍後重試；不會建立另一筆商品。'); } finally { end(); }
  }
  function confirmCard(card: Card) {
    if (!card.record || card.published || busy || pending) return;
    if (card.confirmed) { setCards(old => old.map(current => current.key === card.key ? { ...current, confirmed: false } : current)); return; }
    const issue = firstListingPublishIssue(itemForm(card, shared), [card.record.id]);
    if (issue) {
      setCards(old => old.map(current => current.key === card.key ? { ...current, confirmed: false, error: '' } : current));
      showFieldIssue(card, issue.field, issue.message);
      return;
    }
    try {
      buildListingBody(itemForm(card, shared), card.clientListingId, [card.record.id], true);
      setFieldIssue(null);
      setCards(old => old.map(current => current.key === card.key ? { ...current, confirmed: true, error: '' } : current));
    } catch (failure) {
      setCards(old => old.map(current => current.key === card.key ? { ...current, confirmed: false,
        error: failure instanceof ListingFormError ? failure.message : '請逐欄確認商品資料後再刊登。' } : current));
    }
  }
  async function publishAll() {
    if (!ready || pending || removalRef.current || !keyRef.current || !begin()) return;
    let count = 0, candidate: string | null = null;
    try {
      for (const card of cards) if (card.record && !card.published)
        sellerSync.current?.queue(card.record.id, sellerDraftFromCard(card));
      if (sellerSync.current && !await sellerSync.current.flushAll()) return;
      const confirmed = confirmedBatchCandidates(cards);
      if (!confirmed.length) throw new ListingFormError('請先逐件確認要刊登的商品。');
      for (const card of confirmed) {
        if (!card.record) throw new ListingFormError('仍有照片尚未上傳成功');
        const body = JSON.stringify(buildListingBody(itemForm(card, shared), card.clientListingId, [card.record.id], true));
        candidate = body;
        await privatePendingStore.save(keyRef.current, body);
        setPending(body);
        const result = await api<{ id: string; status: string }>('/listings', { method: 'POST', body });
        if (!uuid(result.id) || result.status !== 'ACTIVE') throw new Error('UNCONFIRMED_PUBLICATION');
        await privatePendingStore.clear(keyRef.current, body);
        setPending(null); candidate = null; count++;
        sellerSync.current?.discard(card.record.id);
        setCards(old => old.map(current => current.key === card.key ? { ...current, published: true } : current));
      }
      if (count) afterDismiss(() => onPublished(count));
    } catch (failure) {
      if (candidate && failure instanceof ApiError && [400, 403, 422].includes(failure.status)) {
        try { await privatePendingStore.clear(keyRef.current, candidate); setPending(null); }
        catch { setError('待確認操作的安全儲存狀態未知，請稍後重試恢復。'); return; }
      }
      setError(`${count ? `已有 ${count} 件成功刊登；` : ''}${failure instanceof ListingFormError ? failure.message : failure instanceof ApiError && failure.status === 403
        ? '刊登前須先驗證手機或 Email；其餘照片仍保留。' : '有商品尚未確認刊登。請重試待確認操作，不會重複建立。'}`);
    } finally { end(); }
  }
  async function leave(action: () => void) {
    if (busyRef.current) return;
    if (cards.some(card => card.local && !card.record)) {
      Alert.alert('照片尚未上傳', '照片已保存在這台裝置的私人草稿中，重開 App 可重試；卸載 App 會遺失尚未上傳的照片。',
        [{ text: '繼續編輯', style: 'cancel' }, { text: '稍後繼續', onPress: () => void leaveAfterFlush(action) }]);
      return;
    }
    await leaveAfterFlush(action);
  }
  async function leaveAfterFlush(action: () => void) {
    if (busyRef.current) return;
    for (const card of cards) if (card.record && !card.published)
      sellerSync.current?.queue(card.record.id, sellerDraftFromCard(card));
    if (sellerSync.current && !await sellerSync.current.flushAll()) return;
    afterDismiss(action);
  }
  async function refreshMarketingDraft(mediaId: string) {
    const rows = await loadPrivateMediaPages(cursor => api<unknown>('/listing-media/unused?purpose=BATCH_ITEM' +
      (cursor ? `&cursor=${cursor}` : '')));
    const raw = rows.find(value => typeof value === 'object' && value !== null && (value as { id?: unknown }).id === mediaId);
    if (!raw || typeof raw !== 'object') throw new Error('PRIVATE_DRAFT_NOT_FOUND');
    const row = raw as Record<string, unknown>;
    const saved = parseSellerDraft(row.sellerDraft ?? null);
    if (!saved || !Number.isSafeInteger(row.sellerDraftVersion)) throw new Error('PRIVATE_DRAFT_INVALID');
    sellerSync.current?.discard(mediaId);
    sellerSync.current?.hydrate(mediaId, row.sellerDraftVersion as number, saved);
    setCards(old => old.map(card => card.record?.id === mediaId ? { ...card,
      form: { ...card.form, ...saved.form }, touched: saved.touched, confirmed: false } : card));
  }
  const input = (value: string, label: string, onChangeText: (text: string) => void, numeric = false, multiline = false, targetKey?: string) =>
    <View style={s.inputGroup} onLayout={event => { if (targetKey && !/:(?:brand|price)$/.test(targetKey)) offsets.current[targetKey] = event.nativeEvent.layout.y; }}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput placeholderTextColor={iosColors.secondaryLabel} accessibilityLabel={label} placeholder={numeric ? '請輸入數字' : '請輸入'} value={value} onChangeText={onChangeText} editable={!busy && !pending && !removalRaw}
        keyboardType={numeric ? 'decimal-pad' : 'default'} multiline={multiline}
        style={[s.input, multiline && s.multiline, highlightKey === targetKey && s.highlight]} />
    </View>;
  return <Modal visible={!leaving} onDismiss={()=>{const action=exitAction.current;exitAction.current=null;action?.();}} animationType="slide" onRequestClose={() => { if (expiryPicker) { setExpiryPicker(false); return; } void leave(onClose); }}><SafeAreaProvider><SafeAreaView style={s.screen}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={[s.header,stackedControls&&s.stackedHeader]}><Text accessibilityRole="header" testID="listing-batch-title" style={[s.title,s.headerTitle]}>連續拍照刊登</Text><Pressable accessibilityRole="button" disabled={busy} onPress={() => void leave(onClose)} style={[s.chip,stackedControls&&s.stackedClose]}><Text style={s.text}>稍後繼續</Text></Pressable></View>
    <ScrollView ref={scrollRef} scrollEnabled={!mapTouch} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'on-drag' : 'none'} contentContainerStyle={s.content}>
      <View style={s.modeCurrent}><Text style={s.modeLabel}>目前模式 · 快速刊登</Text><Text style={s.small}>每張照片建立一件商品，AI 分別補齊資訊；刊登前仍要逐件確認。</Text></View>
      {/* Told before taking photos: the photo AI is overloaded or unreachable, and the photos are still kept. */}
      {!!aiStatus.listingPhoto && <View accessibilityRole="alert" style={s.overloadCard}><Text style={s.overloadText}>{aiNoticeText('listingPhoto', aiStatus.listingPhoto)}</Text></View>}
      <Text style={s.text}>一件商品拍一張照片；相機可連續拍到按取消，相簿可一次選多張。照片先成為私人草稿，你確認後才會公開。</Text>
      {aiAvailable === false && <Text accessibilityRole="alert" style={s.small}>此帳號的 AI 辨識尚未開放；照片仍可私密上傳、手動填寫並刊登，不會進入 AI 隊列。</Text>}
      {!ready && <Text style={s.small}>正在恢復私密照片與待確認操作…</Text>}
      {!!pending && <Pressable accessibilityRole="button" disabled={busy} onPress={() => void reconcile()} style={s.button}><Text style={s.white}>確認先前未完成的刊登</Text></Pressable>}
      <View style={[s.row,stackedControls&&s.stackedRow]}><Pressable accessibilityRole="button" disabled={busy || !ready || aiStatusPending || !!pending||!!removalRaw} onPress={() => void select(true)} style={[s.button,stackedControls&&s.stackedButton]}><Text style={s.white}>連續拍照</Text></Pressable><Pressable accessibilityRole="button" disabled={busy || !ready || aiStatusPending || !!pending||!!removalRaw} onPress={() => void select(false)} style={[s.button,stackedControls&&s.stackedButton]}><Text style={s.white}>批次選照片</Text></Pressable></View>
      {!!captureProgress && <Text accessibilityLiveRegion="polite" style={s.small}>{captureProgress}</Text>}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void leave(onAdvanced)} style={s.modeAlternative}><Text style={s.modeAlternativeTitle}>進階模式 · 選用  ↗</Text><Text style={s.small}>同一件商品多角度拍攝，或自行逐欄精細刊登</Text></Pressable>
      {!!removalNotice&&<View style={s.card}><Text accessibilityRole="alert" style={s.small}>{removalNotice}</Text>{removalRaw&&<><Pressable accessibilityRole="button" disabled={busy} onPress={()=>void recoverRemoval()} style={s.chip}><Text style={s.text}>{removalKnown?.state==='REMOVED'?'完成移除紀錄清理':'查核原草稿移除'}</Text></Pressable>{!removalKnown&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>void recoverRemoval(true)} style={s.chip}><Text style={s.text}>明確重試原移除</Text></Pressable>}{removalKnown&&removalKnown.state!=='REMOVED'&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>void recoverRemoval(false,true)} style={s.chip}><Text style={s.text}>結束這次移除並重新讀取</Text></Pressable>}</>}</View>}
      <Text style={s.section}>商品草稿 {cards.filter(card => !card.published).length}/{MAX_ITEMS}</Text>
      {legacyRecoveryError && <Text style={s.error}>舊版未分類照片暫時無法讀取；批次照片仍可使用。請稍後重開再檢查舊照片。</Text>}
      {legacyPhotos.length > 0 && <View style={s.card}><Text style={s.cardTitle}>舊版未分類照片</Text>
        <Text style={s.small}>舊版照片可能是同件商品的多角度照；只有你明確選擇後，才會當成一件批次商品。</Text>
        {legacyPhotos.map(photo => <View key={photo.id} style={s.row}><PrivateListingPhoto thumbnailUrl={photo.thumbnailUrl}
          apiUrl={apiUrl} token={token} style={s.image} label="舊版未分類商品照片" />
          <Pressable accessibilityRole="button" disabled={busy || !!pending||!!removalRaw || cards.filter(card => !card.published).length >= MAX_ITEMS}
            onPress={() => void adoptLegacy(photo)} style={s.chip}><Text style={s.text}>將此照片作為一件商品</Text></Pressable></View>)}
      </View>}
      {cards.map((card, index) => <View key={card.key} onLayout={event => { offsets.current[`card:${card.key}`] = event.nativeEvent.layout.y; }} style={s.card}>
        <View onLayout={event => { offsets.current[`${card.key}:photo`] = event.nativeEvent.layout.y; }} style={[s.row, highlightKey === `${card.key}:photo` && s.highlight]}><PrivateListingPhoto localUri={card.local ? card.uri : undefined}
          thumbnailUrl={card.record?.thumbnailUrl} apiUrl={apiUrl} token={token} style={s.image} label={`第${index + 1}件商品照片`} />
          <View style={s.grow}><Text style={s.cardTitle}>第 {index + 1} 件 {card.published ? '· 已刊登' : ''}</Text><Text style={s.small}>{card.ai === 'COMPLETED' ? 'AI 草稿已完成，請確認' : card.ai === 'PENDING' || card.ai === 'PROCESSING' ? aiQueueText('photo', card.ai, card.queue) : card.ai === 'FAILED' ? photoAiFailedText(card.aiRetryLimit === true) : card.record ? aiAvailable === false ? '照片已私密保存，可手動編輯' : '照片已私密保存，可開始 AI 辨識' : '等待上傳'}</Text></View></View>
        {!card.published && <View style={s.row}><Pressable accessibilityRole="button" disabled={busy || !!pending||!!removalRaw} accessibilityLabel={`移除第${index+1}件草稿與照片`} onPress={() => askRemove(card,index)} style={[s.chip,{borderColor:iosColors.danger}]}><Text style={[s.text,{color:iosColors.danger}]}>移除這件草稿</Text></Pressable></View>}
        {issueText(`${card.key}:photo`)}
        {!!card.draft && <><Text accessibilityLabel={`第${index + 1}件 AI 二手參考價：${card.draft.estimatedPriceLowTwd === null ? '無法可靠估價' : `NT$ ${card.draft.estimatedPriceLowTwd}–${card.draft.estimatedPriceHighTwd}`}`} style={s.small}>AI 二手參考價：{card.draft.estimatedPriceLowTwd === null ? '無法可靠估價' : `NT$ ${card.draft.estimatedPriceLowTwd}–${card.draft.estimatedPriceHighTwd}`}</Text><Text style={s.small}>{card.draft.priceBasis || '圖片不足以推定市場價格'}</Text><Text style={s.small}>待確認：{card.draft.uncertainties.join('、') || '請仍確認實際商品狀況'}</Text>{Object.keys(card.touched).length > 0 && <Pressable accessibilityRole="button" disabled={busy || !!pending||!!removalRaw} style={s.chip} onPress={() => setCards(old => old.map(current => current.key === card.key ? applyAi({ ...current, touched: {} }, { mediaId: card.record!.id, status: 'COMPLETED', draft: card.draft }) : current))}><Text style={s.text}>重新套用 AI 建議</Text></Pressable>}</>}
        {input(card.form.title, `第${index + 1}件商品名稱`, value => changeCard(card.key, 'title', value), false, false, `${card.key}:title`)}
        {issueText(`${card.key}:title`)}
        {input(card.form.description, `第${index + 1}件商品描述`, value => changeCard(card.key, 'description', value), false, true, `${card.key}:description`)}
        {issueText(`${card.key}:description`)}
        <View onLayout={event => { offsets.current[`${card.key}:brand`] = event.nativeEvent.layout.y; offsets.current[`${card.key}:price`] = event.nativeEvent.layout.y; }} style={s.row}>
          {input(card.form.brand, `第${index + 1}件品牌（可留空）`, value => changeCard(card.key, 'brand', value), false, false, `${card.key}:brand`)}
          {giftPrice(card.form.price) ? <View style={s.inputGroup}><Text style={s.fieldLabel}>{`第${index + 1}件售價`}</Text><View accessible accessibilityLabel={`第${index + 1}件售價：${GIFT_PRICE_TEXT}`} style={[s.input, s.giftPrice]}><Text style={s.small}>{GIFT_PRICE_TEXT}</Text></View></View>
            : input(card.form.price, `第${index + 1}件售價 TWD`, value => changeCard(card.key, 'price', value), true, false, `${card.key}:price`)}
        </View>
        {issueText(`${card.key}:brand`)}{issueText(`${card.key}:price`)}
        {!!card.draft && !card.touched.price && card.draft.estimatedPriceLowTwd !== null &&
          <Text style={s.small}>目前售價由 AI 參考區間中間值預填，不是已驗證行情；刊登前請確認或修改。</Text>}
        <View onLayout={event => { offsets.current[`${card.key}:condition`] = event.nativeEvent.layout.y; }} style={[s.row, highlightKey === `${card.key}:condition` && s.highlight]}>{(['USED', 'NEW', 'GIFT'] as const).map(value => <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: conditionChoice(card.form) === value }} disabled={busy || !!pending||!!removalRaw} style={[s.chip, conditionChoice(card.form) === value && s.selected]} onPress={() => chooseCardCondition(card.key, value)}><Text style={s.text}>{value === 'USED' ? '二手' : value === 'NEW' ? '新品' : GIFT_CHOICE_LABEL}</Text></Pressable>)}</View>
        {giftPrice(card.form.price) && <Text style={s.small}>選了贈物就是免費送；要收錢請改回二手或新品。</Text>}
        {issueText(`${card.key}:condition`)}
        <View onLayout={event => { offsets.current[`${card.key}:category`] = event.nativeEvent.layout.y; }} style={[s.wrap, highlightKey === `${card.key}:category` && s.highlight]}>{CATEGORIES.map(([value, label]) => <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: card.form.category === value }} disabled={busy || !!pending||!!removalRaw} style={[s.chip, card.form.category === value && s.selected]} onPress={() => changeCard(card.key, 'category', value)}><Text style={s.small}>{label}</Text></Pressable>)}</View>
        {issueText(`${card.key}:category`)}
        {!!card.error && <Text style={s.error}>{card.error}</Text>}
        {!card.published && card.record && card.ai === 'COMPLETED' && <MarketingAssistant api={api} apiUrl={apiUrl} aiNotice={aiStatus.marketing}
          token={token} sourceMediaId={card.record.id} beforeStart={async () => {
            if (busy || !!pending||!!removalRaw || card.form.title.trim().length < 3 || card.form.description.trim().length < 10 || !card.form.price.trim()) return false;
            sellerSync.current?.queue(card.record!.id, sellerDraftFromCard(card));
            return await sellerSync.current!.flush(card.record!.id);
          }} onApproved={() => refreshMarketingDraft(card.record!.id)} />}
        {!card.published && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: card.confirmed, disabled: busy || !!pending||!!removalRaw || !card.record }}
          disabled={busy || !!pending||!!removalRaw || !card.record} onPress={() => confirmCard(card)} style={s.chip}><Text style={s.text}>{card.confirmed ? '☑' : '☐'} 我已逐欄確認第 {index + 1} 件商品的照片、內容及售價</Text></Pressable>}
        {!card.published && (!card.record || aiAvailable !== false && !card.aiRetryLimit && (card.ai === 'FAILED' || card.ai === 'SKIPPED')) && <View style={s.row}><Pressable accessibilityRole="button" disabled={busy || !!pending||!!removalRaw} onPress={() => void retry(card)} style={s.chip}><Text style={s.text}>{!card.record ? '重新上傳照片' : card.ai === 'FAILED' ? '重新辨識' : '開始 AI 辨識'}</Text></Pressable></View>}
      </View>)}
      <View onLayout={event => { offsets.current['shared:location'] = event.nativeEvent.layout.y; }} style={[s.group, highlightKey === 'shared:location' && s.highlight]}>
        <Text style={s.section}>商品地點 · 刊登必要</Text>
        <ListingLocationPicker api={api} value={shared} disabled={busy||!!pending||!!removalRaw} onMapTouch={setMapTouch} onChange={value=>{setShared(old=>({...old,...value,consent:false}));setCards(old=>old.map(card=>({...card,confirmed:false})));setFieldIssue(null);}}/>
        {issueText('shared:location')}
      </View>
      <View onLayout={event => { offsets.current['shared:delivery'] = event.nativeEvent.layout.y; }} style={[s.group, highlightKey === 'shared:delivery' && s.highlight]}>
        <Text style={s.section}>交付方式 · 至少選一項</Text>
        {(['meetup', 'shipping', 'negotiable'] as const).map(key => <Pressable key={key} accessibilityRole="checkbox" accessibilityState={{ checked: shared[key] }} disabled={busy || !!pending||!!removalRaw} onPress={() => changeShared(key, !shared[key])} style={s.chip}><Text style={s.text}>{shared[key] ? '☑' : '☐'} {key === 'meetup' ? '可面交' : key === 'shipping' ? '可寄送' : '價格可議'}</Text></Pressable>)}
        {issueText('shared:delivery')}
      </View>
      <View onLayout={event => { offsets.current['shared:expiryDate'] = event.nativeEvent.layout.y; }} style={[s.group, highlightKey === 'shared:expiryDate' && s.highlight]}>
        <Text style={s.section}>失效日期 · 選用</Text><Text style={s.defaultBadge}>{shared.expiryDate ? `已自訂：${shared.expiryDate}` : '預設：刊登後 30 天'}</Text>
        <Pressable accessibilityRole="button" disabled={busy || !!pending||!!removalRaw} onPress={() => setExpiryPicker(true)} style={s.chip}><Text style={s.text}>自訂失效日期</Text></Pressable>
        {!!shared.expiryDate && <Pressable accessibilityRole="button" disabled={busy || !!pending||!!removalRaw} onPress={() => changeShared('expiryDate', '')} style={s.chip}><Text style={s.text}>改用預設 30 天</Text></Pressable>}
        {expiryPicker && !busy && !pending && !removalRaw && <ListingExpiryPicker value={shared.expiryDate} onApply={date => { changeShared('expiryDate', date); setExpiryPicker(false); }} onCancel={() => setExpiryPicker(false)} />}
        {issueText('shared:expiryDate')}
      </View>
      <View onLayout={event => { offsets.current['shared:consent'] = event.nativeEvent.layout.y; }} style={[s.group, highlightKey === 'shared:consent' && s.highlight]}>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: shared.consent }} disabled={busy || !!pending||!!removalRaw} onPress={() => changeShared('consent', !shared.consent)} style={s.chip}><Text style={s.text}>{shared.consent ? '☑' : '☐'} 在地圖顯示這批商品的大約位置（約 2 公里範圍），到這次刊登結束為止（選填）</Text></Pressable>
        <Text style={s.small}>不勾選也能刊登。隨時可以在「我的商品」停止顯示；不是你的即時定位。</Text>{issueText('shared:consent')}
      </View>
      <Text style={s.small}>重新開啟草稿時，位置、交付方式與失效日期需再次確認；精確定位不保存在私人商品草稿。</Text>
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}{busy && <ActivityIndicator accessibilityLabel="處理照片或刊登中" />}
      {cards.some(card => !card.published) && <Pressable accessibilityRole="button" disabled={busy || !ready || !!pending||!!removalRaw || confirmedBatchCandidates(cards).length === 0} onPress={() => void publishAll()} style={s.button}><Text style={s.white}>刊登已逐件確認的商品（{confirmedBatchCandidates(cards).length}）</Text></Pressable>}
      <Text style={s.small}>AI 參考價不是已驗證行情；無法可靠估價的商品仍須由賣家決定售價。未刊登照片只對本人可見，稍後可恢復或刪除。</Text>
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView></SafeAreaProvider></Modal>;
}

const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: iosColors.background }, flex: { flex: 1 },
  header: { minHeight: 56, paddingHorizontal: iosSpacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: iosColors.separator },
  headerTitle:{flexShrink:1,minWidth:0},stackedHeader:{flexDirection:'column',alignItems:'stretch',gap:8,paddingVertical:8},stackedClose:{alignSelf:'flex-end',maxWidth:'100%'},stackedRow:{flexDirection:'column',alignItems:'stretch'},stackedButton:{flex:0,width:'100%'},
  content: { padding: iosSpacing.lg, gap: iosSpacing.md, paddingBottom: 48 }, title: { ...iosType.title, color: iosColors.label },
  text: { ...iosType.body, color: iosColors.label }, small: { ...iosType.subheadline, color: iosColors.secondaryLabel },
  section: { ...iosType.headline, color: iosColors.label, marginTop: iosSpacing.md }, row: { flexDirection: 'row', alignItems: 'center', gap: iosSpacing.sm }, wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: iosSpacing.xs }, grow: { flex: 1 },
  button: { flex: 1, minHeight: minimumTapSize, backgroundColor: iosColors.tint, borderRadius: iosRadius.control, alignItems: 'center', justifyContent: 'center', padding: iosSpacing.sm },
  white: { ...iosType.headline, color: iosColors.white }, chip: { minHeight: minimumTapSize, borderRadius: iosRadius.control, backgroundColor: iosColors.surface, padding: iosSpacing.sm, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator }, selected: { borderColor: iosColors.tint, backgroundColor: iosColors.tintSoft },
  inputGroup: { flex: 1, gap: iosSpacing.xs }, giftPrice: { justifyContent: 'center', backgroundColor: iosColors.background }, fieldLabel: { ...iosType.subheadline, color: iosColors.label, fontWeight: '600' },
  input: { minWidth: 100, minHeight: 50, borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, borderRadius: iosRadius.control, backgroundColor: iosColors.surface, padding: iosSpacing.sm, fontSize: 16, color: iosColors.label, ...iosShadow }, multiline: { minHeight: 108, textAlignVertical: 'top' },
  card: { padding: iosSpacing.md, gap: iosSpacing.sm, backgroundColor: iosColors.surface, borderRadius: iosRadius.card, ...iosShadow }, cardTitle: { ...iosType.headline, color: iosColors.label }, image: { width: 100, height: 100, borderRadius: iosRadius.control, backgroundColor: iosColors.surfaceSecondary },
  error: { ...iosType.subheadline, color: iosColors.danger, backgroundColor: iosColors.dangerSoft, padding: iosSpacing.sm, borderRadius: iosRadius.control },
  group: { gap: iosSpacing.sm },
  highlight: { borderWidth: 2, borderColor: iosColors.warning, backgroundColor: '#FFF3D9', borderRadius: iosRadius.control, padding: iosSpacing.xs },
  overloadCard: { backgroundColor: iosColors.surface, borderRadius: iosRadius.control, borderWidth: StyleSheet.hairlineWidth,
    borderColor: iosColors.separator, padding: iosSpacing.md },
  overloadText: { ...iosType.footnote, color: iosColors.label, fontWeight: '600' },
  modeCurrent: { gap: iosSpacing.xs, backgroundColor: iosColors.tintSoft, borderColor: iosColors.tint,
    borderWidth: 1, borderRadius: iosRadius.card, padding: iosSpacing.md },
  modeLabel: { ...iosType.headline, color: iosColors.tint },
  modeAlternative: { minHeight: minimumTapSize, gap: iosSpacing.xs, backgroundColor: iosColors.surface,
    borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, borderRadius: iosRadius.card, padding: iosSpacing.md },
  modeAlternativeTitle: { ...iosType.headline, color: iosColors.label },
  defaultBadge: { ...iosType.subheadline, color: iosColors.brand, backgroundColor: iosColors.brandSoft,
    alignSelf: 'flex-start', paddingHorizontal: iosSpacing.sm, paddingVertical: iosSpacing.xs, borderRadius: iosRadius.pill },
});
