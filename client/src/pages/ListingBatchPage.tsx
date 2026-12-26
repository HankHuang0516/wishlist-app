import { useCallback, useEffect, useRef, useState } from 'react';
import type { FocusEvent } from 'react';
import { Link } from 'react-router-dom';
import { Camera, ImagePlus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import ListingLocationPicker from '../components/ListingLocationPicker';
import { api, ApiFailure } from '../lib/marketplaceApi';
import PrivatePhoto from '../components/PrivateMarketplacePhoto';
import MarketingAssistantWeb from '../components/MarketingAssistantWeb';
import { useAuth } from '../context/AuthContext';
import { buildPublishedListing, emptyListingDraft, firstListingPublishIssue, isUuid, listingCategories, mergeAiDraft, parseAiState, parseSellerDraft, prepareListingUploadFile, sameSellerContent } from '../lib/listingBatch';
import { aiNoticeText, aiQueueText, photoAiFailedText, type AiQueue } from '../../../mobile/shared/aiQueueCopy';
import { useAiStatus } from '../lib/aiStatusWeb';
import type { AiDraft, AiState, AiStatus, ListingDraftForm, ListingField, ListingPublishField, ListingTouched, PublishDetails, SellerDraft } from '../lib/listingBatch';
import { loadPrivateMediaPages } from '../lib/listingUploadJournal';
import { chooseCondition, conditionChoice, giftPrice, isConditionChoice, GIFT_CHOICE_LABEL, GIFT_PRICE_TEXT } from '../../../mobile/shared/listingGiftChoice';
import { API_URL } from '../config';
import { getDisplayLocale } from '../utils/localization';
import { pendingRequestKey, privatePendingStore } from '../lib/webPendingStore';
import { abandonListingCreation, listingCreationJournal, parseListingCreationJournal, readListingCreation, sendListingCreation, type ListingCreationResult } from '../lib/listingCreationWeb';
import { abandonPhotoUpload, parsePhotoUploadJournal, photoUploadJournal, readPhotoUpload, sendPhotoUpload, type PhotoUploadResult } from '../lib/listingPhotoUploadWeb';
import { abandonSellerDraftOperation, parseSellerDraftJournal, readSellerDraftOperation, sellerDraftJournal, sendSellerDraftOperation, type SellerDraftResult } from '../lib/sellerDraftWeb';

import { abandonPhotoRemoval, parsePhotoRemovalJournal, photoRemovalJournal, readPhotoRemoval, sendPhotoRemoval, type PhotoRemovalResult } from '../lib/privatePhotoRemovalWeb';
import { ListingComposerDrafts } from '../lib/listingComposerDraft';
import DateField from '../components/DateField';

type Card = { unavailable?: boolean; serverDraft:SellerDraft|null; id: string; clientListingId: string; form: ListingDraftForm; touched: ListingTouched; version: number;
  ai: AiStatus; draft: AiDraft | null; queue?: AiQueue | null; aiRetryLimit?: boolean; dirty: boolean; saving: boolean; publishing: boolean; published: boolean;
  error: string; confirmed: boolean };
const emptyDetails: PublishDetails = { county: '', district: '', latitude: '', longitude: '', meetup: true, shipping: false, negotiable: false, expiryDate: '', consent: false };
const pendingKey = (userId: number) => `wishlist:listing-pending:${userId}`;

function fromMedia(raw: unknown): Card {
  if (!raw || typeof raw !== 'object') throw new Error('私人照片資料不正確');
  const row = raw as Record<string, unknown>;
  if (!isUuid(row.id) || !Number.isSafeInteger(row.sellerDraftVersion) || (row.sellerDraftVersion as number) < 0) throw new Error('私人照片資料不正確');
  const ai = parseAiState({ mediaId: row.id, status: row.aiDraftStatus, draft: row.aiDraft ?? null, aiDraftAttempts: row.aiDraftAttempts }, row.id);
  const saved = parseSellerDraft(row.sellerDraft ?? null);
  const touched = saved?.touched ?? {};
  const form = ai.draft ? mergeAiDraft(saved?.form ?? emptyListingDraft(), touched, ai.draft) : saved?.form ?? emptyListingDraft();
  return { id: row.id, serverDraft:saved, clientListingId: saved?.clientListingId ?? crypto.randomUUID(), form, touched,
    version: row.sellerDraftVersion as number, ai: ai.status, draft: ai.draft, aiRetryLimit: ai.retryLimitReached === true, dirty: !saved || !sameSellerContent({ form, touched }, saved),
    saving: false, publishing: false, published: false, error: '', confirmed: false };
}

function applyAi(card: Card, ai: AiState): Card {
  const form = ai.draft ? mergeAiDraft(card.form, card.touched, ai.draft) : card.form;
  const changed = !sameSellerContent(card, { form, touched: card.touched });
  // An identical poll is not a new suggestion. Changed evidence also requires
  // review even when the editable fields happen to remain the same.
  const reviewChanged = changed || JSON.stringify(ai.draft) !== JSON.stringify(card.draft);
  return { ...card, ai: ai.status, draft: ai.draft, queue: ai.queue ?? null, aiRetryLimit: ai.retryLimitReached === true, form, dirty: card.dirty || changed,
    confirmed: reviewChanged ? false : card.confirmed, error: '' };
}

function SignInToSell() {
  const zh = getDisplayLocale().startsWith('zh');
  return <div className="mx-auto max-w-xl rounded-3xl bg-white p-8 text-center shadow-sm">
    <Camera className="mx-auto h-10 w-10 text-stone-500" aria-hidden="true" />
    <h1 className="mt-3 text-2xl font-bold">{zh ? '拍張照就能刊登' : 'Take a photo to list your item'}</h1>
    <p className="mt-2 text-stone-600">{zh ? '請先登入，登入後會回到這一頁。' : 'Sign in first. You will come back to this page.'}</p>
    <Link to="/login?next=%2Fsell" className="mt-6 inline-flex min-h-11 min-w-40 items-center justify-center rounded-md bg-muji-primary px-6 py-2 font-medium text-white shadow-sm hover:bg-opacity-90">{zh ? '登入' : 'Sign in'}</Link>
  </div>;
}

export default function ListingBatchPage() {
  const { token, user } = useAuth();
  if (!token || !user) return <SignInToSell />;
  // A new account gets a new component instance. Late responses from the
  // previous account cannot populate the replacement account's draft state.
  return <ListingBatchSession key={`${user.id}:${token}`} token={token} userId={user.id} />;
}

function ListingBatchSession({ token, userId }: { token: string; userId: number }) {
  const [cards, setCards] = useState<Card[]>([]);
  const [details, setDetails] = useState<PublishDetails>(emptyDetails);
  const [ready, setReady] = useState(false);
  // Read once for the page, after its private records are confirmed: the photo AI notice at the top and every
  // card's marketing assistant.
  const aiStatus = useAiStatus(token, ready);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState('');
  const [legacy, setLegacy] = useState('');
  const [legacyVerified, setLegacyVerified] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [readTick, setReadTick] = useState(0);
  const [cleanupOnly, setCleanupOnly] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [photoPending, setPhotoPending] = useState('');
  const [photoLegacy, setPhotoLegacy] = useState(false);
  const [photoCleanup, setPhotoCleanup] = useState(false);
  const [photoCancel, setPhotoCancel] = useState(false);
  const photoJournalKey = useRef('');
  const photoConfirmed = useRef<PhotoUploadResult | null>(null);
  const [draftPending, setDraftPending] = useState('');
  const [draftInFlight, setDraftInFlight] = useState(false);
  const [draftCleanup, setDraftCleanup] = useState(false);
  const [draftDecision, setDraftDecision] = useState(false);
  const [draftCancel, setDraftCancel] = useState(false);
  const draftKey = useRef('');
  const draftOperation = useRef('');
  const draftConfirmed = useRef<SellerDraftResult | null>(null);
  const draftOutcomeApplied = useRef(false);
  const [removalPending,setRemovalPending] = useState('');
  const [removalCleanup,setRemovalCleanup] = useState(false);
  const [removalDecision,setRemovalDecision] = useState(false);
  const [removalCancel,setRemovalCancel] = useState(false);
  const removalKey = useRef(''), removalOperation = useRef('');
  const removalConfirmed = useRef<PhotoRemovalResult|null>(null);
  const journalKey = useRef('');
  const confirmedResult = useRef<ListingCreationResult | null>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending || photoPending || removalPending || (!draftInFlight ? draftPending : '') || (photoLegacy ? 'legacy-photo' : '') || (legacy && !legacyVerified ? legacy : '') || (storageError ? 'unavailable' : '');
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  // Uploads wait for the AI status only where AI reads the photos; without AI for this account there is nothing to wait for.
  const aiStatusPending = aiAvailable !== false && !aiStatus.loaded;
  const [invalid, setInvalid] = useState<{ cardId: string; field: ListingPublishField | 'review' } | null>(null);
  const fieldNodes = useRef(new Map<string, HTMLElement>());
  const busyRef = useRef(false);
  const savingIds = useRef(new Set<string>());
  const pollIds = useRef(new Set<string>());
  const lifetime = useRef(0);
  const [,setLocalTick]=useState(0);
  const localAlive=useRef(true);
  const localSession=useRef<ListingComposerDrafts|null>(null);
  if(!localSession.current)localSession.current=new ListingComposerDrafts(API_URL,userId,privatePendingStore,()=>{if(localAlive.current)setLocalTick(tick=>tick+1);});
  const localDrafts=localSession.current;
  const localFailed=localDrafts.failed;
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const hasPendingAi = cards.some(card => card.ai === 'PENDING' || card.ai === 'PROCESSING');
  const confirmedCards = cards.filter(card => card.confirmed && !card.published && !card.unavailable && !localDrafts.get(card.id)?.conflict);
  const locked = busy || !!pending || !!photoPending || !!removalPending || !!draftPending && !draftInFlight || photoLegacy || !!legacy && !legacyVerified || storageError || !ready;
  // save() holds a batch-wide lock before draftPending is set; every action that refuses during it shows as disabled.
  const actionsLocked = locked || !!draftPending || localFailed || cards.some(card => card.saving);

  useEffect(() => {
    localAlive.current=true;
    lifetime.current++;
    return () => { localAlive.current=false;lifetime.current++; };
  }, []);

  const reload = useCallback(async () => {
    const epoch = lifetime.current;
    const loadBatch = () => loadPrivateMediaPages(cursor => api<unknown>(token,
      '/listing-media/unused?purpose=BATCH_ITEM' + (cursor ? `&cursor=${cursor}` : '')));
    const [items, availability] = await Promise.all([loadBatch(),
      api<{ available: boolean }>(token, '/listing-media/ai-availability').catch(() => null)]);
    // Private uploads can span multiple 30-item pages. The 12-item limit
    // applies only to new captures, never to owner recovery.
    const recovered = items.slice().reverse().map(fromMedia);
    await localDrafts.restore(recovered.map(card=>({id:card.id,version:card.version,serverDraft:card.serverDraft,draft:{clientListingId:card.clientListingId,form:card.form,touched:card.touched}})));
    if (epoch !== lifetime.current) return [];
    const localCards:Card[]=recovered.map(card=>{const entry=localDrafts.get(card.id);return entry?.raw?{...card,...entry.value.draft,dirty:!sameSellerContent(card,entry.value.draft)||entry.conflict,confirmed:false}:card;});
    for(const [id,entry] of localDrafts.entries)if(entry.raw&&!recovered.some(card=>card.id===id))localCards.push({id,...entry.value.draft,serverDraft:null,version:entry.value.baseVersion,ai:'SKIPPED',draft:null,dirty:true,saving:false,publishing:false,published:false,confirmed:false,unavailable:true,error:'本機文字仍保留；照片已不在可編輯的私人清單，請到我的商品核對。'});
    setCards(old => [...localCards.map(card => {
      const previous = old.find(item => item.id === card.id);
      if (previous?.dirty || previous?.published) return {...previous,unavailable:card.unavailable,serverDraft:card.serverDraft};
      return previous && previous.version === card.version && sameSellerContent(previous, card) &&
        JSON.stringify(previous.draft) === JSON.stringify(card.draft) ? { ...card, confirmed: previous.confirmed } : card;
    }),
      ...old.filter(card => !localCards.some(item=>item.id===card.id)&&(card.published||card.dirty)).map(card=>card.published?card:{...card,unavailable:true,confirmed:false})]);
    setAiAvailable(typeof availability?.available === 'boolean' ? availability.available : null);
    setMessage('');
    setReady(true);
    return recovered;
  }, [token, userId,localDrafts]);

  useEffect(() => {
    setReady(false); if (readTick === 0) setCards([]); setMessage(''); setAiAvailable(null);
    const epoch = lifetime.current;
    let active = true;
    void (async () => {
      let stored: string | null, previous: string, storedPhoto: string | null, storedDraft: string | null, storedRemoval: string | null;
      try {
        const key = await pendingRequestKey(API_URL, userId, 'listing');
        stored = await privatePendingStore.get(key);
        const photoKey = await pendingRequestKey(API_URL, userId, 'listing-photo');
        storedPhoto = await privatePendingStore.get(photoKey);
        if (storedPhoto) await parsePhotoUploadJournal(storedPhoto);
        const localDetails=await localDrafts.loadDetails();
        if(localDetails&&active&&epoch===lifetime.current)setDetails(localDetails);
        const sellerKey = await pendingRequestKey(API_URL, userId, 'listing-draft');
        storedDraft = await privatePendingStore.get(sellerKey);
        if (storedDraft) await parseSellerDraftJournal(storedDraft);
        const removeKey = await pendingRequestKey(API_URL,userId,'listing-photo-remove');
        storedRemoval = await privatePendingStore.get(removeKey);
        if(storedRemoval) await parsePhotoRemovalJournal(storedRemoval);
        previous = localStorage.getItem(pendingKey(userId)) ?? '';
        if (stored) await parseListingCreationJournal(stored);
        if (!active || epoch !== lifetime.current) return;
        removalKey.current = removeKey; removalOperation.current = storedRemoval ?? ''; setRemovalPending(storedRemoval ?? '');
        setRemovalCleanup(false); setRemovalDecision(false); setRemovalCancel(false); removalConfirmed.current = null;
        journalKey.current = key; setPending(stored ?? ''); setLegacy(previous); setLegacyVerified(false);
        photoJournalKey.current = photoKey; setPhotoPending(storedPhoto ?? '');
        draftKey.current = sellerKey; draftOperation.current = storedDraft ?? ''; setDraftPending(storedDraft ?? '');
        setDraftInFlight(false); setDraftCleanup(false); setDraftDecision(false); setDraftCancel(false); draftConfirmed.current = null; draftOutcomeApplied.current = false;
        setPhotoLegacy(!!localStorage.getItem(`wishlist:listing-upload-pending:${userId}`));
        setPhotoCleanup(false); setPhotoCancel(false); photoConfirmed.current = null;
        setStorageError(false); setCleanupOnly(false); confirmedResult.current = null;
      } catch {
        if (active && epoch === lifetime.current) { setStorageError(true); setMessage('此瀏覽器無法讀取安全刊登紀錄；為避免重複刊登，已暫停新增照片與發布。請允許網站儲存空間後重試恢復。'); }
        return;
      }
      try {
        await reload();
        if(storedRemoval && active && epoch === lifetime.current) {
          await finishPhotoRemoval(storedRemoval,await readPhotoRemoval(token,storedRemoval,userId),epoch);
        }
        if (storedDraft && active && epoch === lifetime.current) {
          const journal = await parseSellerDraftJournal(storedDraft);
          if (readTick === 0&&!localDrafts.get(journal.mediaId)?.raw) setCards(old => old.map(card => card.id === journal.mediaId ? { ...card, ...journal.draft, dirty: true, confirmed: false } : card));
          const result = await readSellerDraftOperation(token, storedDraft, userId);
          if (active && epoch === lifetime.current) await finishSellerDraft(storedDraft, result, epoch);
        }
        if (!active || epoch !== lifetime.current) return;
        // Reopening is GET-only. An absent receipt is not proof that a POST
        // will never commit, and never authorizes automatic retransmission.
        if (stored) {
          const result = await readListingCreation(token, stored, userId);
          if (active && epoch === lifetime.current) await finishCreation(stored, result, epoch);
        }
        if (previous && active && epoch === lifetime.current) await checkLegacy(previous, epoch);
        if (storedPhoto && active && epoch === lifetime.current) {
          const result = await readPhotoUpload(token, storedPhoto, userId);
          if (active && epoch === lifetime.current) await finishPhotoUpload(storedPhoto, result, epoch);
        }
      } catch (error) {
        if (active && epoch === lifetime.current) setMessage(removalConfirmed.current
          ? '原移除回執已確認，但目前清單尚未同步；請只重試查核與清理，不要重送。'
          : `恢復仍待確認：${(error as Error).message}。不會自動重新刊登。`);
      }
    })();
    return () => { active = false; };
  }, [token, userId, reload, readTick]);

  useEffect(()=>{
    if(!ready)return;
    for(const card of cards)if(!card.published&&!card.unavailable)localDrafts.stage(card.id,{clientListingId:card.clientListingId,form:card.form,touched:card.touched});
    localDrafts.stageDetails(details);
  },[cards,details,ready,localDrafts]);

  useEffect(() => {
    if (!token || !ready || !hasPendingAi) return;
    let active = true;
    const timer = window.setInterval(() => {
      if (busyRef.current || draftOperation.current || removalOperation.current || localDrafts.failed) return;
      for (const card of cardsRef.current.filter(item => item.ai === 'PENDING' || item.ai === 'PROCESSING')) {
        if (pollIds.current.has(card.id)) continue;
        pollIds.current.add(card.id);
        void api<unknown>(token, `/listing-media/${card.id}/ai-draft`).then(raw => {
          const ai = parseAiState(raw, card.id);
          if (!active || busyRef.current || draftOperation.current || removalOperation.current) return;
          setCards(current => current.map(item => item.id === card.id && !item.publishing && !item.published ? applyAi(item, ai) : item));
        }).catch(() => { /* Preserve queue state; seller may retry explicitly. */ }).finally(() => pollIds.current.delete(card.id));
      }
    }, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [token, ready, hasPendingAi]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!busy && !localDrafts.writing && !localDrafts.failed && !pending && !photoPending && !removalPending && !draftPending && !photoLegacy && !(legacy && !legacyVerified) && !storageError && !cards.some(card => card.dirty)) return;
      event.preventDefault(); event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy, pending, photoPending, removalPending, draftPending, photoLegacy, legacy, legacyVerified, storageError, cards]);

  const replace = (id: string, change: (card: Card) => Card) => setCards(old => old.map(card => card.id === id ? change(card) : card));
  function updateField(id: string, field: ListingField, value: string) {
    if (busyRef.current || pendingRef.current || localDrafts.failed) return;
    setInvalid(null);
    replace(id, card => ({ ...card, form: { ...card.form, [field]: value }, touched: { ...card.touched, [field]: true }, dirty: true, confirmed: false, error: '' }));
  }
  // 新舊狀態的「贈物」選項（Hank 2026-12-05）：選了售價變 0（算賣家改過，AI 的建議價不會蓋掉），換回二手或全新時售價清空重填。
  function chooseCardCondition(id: string, value: string) {
    if (busyRef.current || pendingRef.current || localDrafts.failed || !isConditionChoice(value)) return;
    setInvalid(null);
    replace(id, card => ({ ...card, form: chooseCondition(card.form, value), touched: { ...card.touched, condition: true, price: true }, dirty: true, confirmed: false, error: '' }));
  }
  function updateDetails(change: Partial<PublishDetails>) {
    if (busyRef.current || pendingRef.current || localDrafts.failed) return;
    setInvalid(null);
    setDetails(old => ({ ...old, ...change, consent: 'consent' in change ? !!change.consent : false }));
    setCards(old => old.map(card => card.published ? card : { ...card, confirmed: false, error: '' }));
  }
  function fieldProps(cardId: string, field: ListingPublishField | 'review') {
    const highlighted = invalid?.field === field && (cardId === 'shared' || invalid.cardId === cardId);
    return { ref: (node: HTMLElement | null) => {
      const key = `${cardId}:${field}`;
      if (node) fieldNodes.current.set(key, node); else fieldNodes.current.delete(key);
    }, 'aria-invalid': highlighted || undefined, 'aria-describedby': highlighted ? `listing-error-${invalid?.cardId}` : undefined,
      style: highlighted ? { outline: '3px solid #dc2626', outlineOffset: '3px', scrollMarginTop: '100px' } : { scrollMarginTop: '100px' },
      'data-highlighted': highlighted ? 'true' : undefined };
  }
  function sharedProps(field: ListingPublishField) { return fieldProps('shared', field); }
  function showIssue(card: Card, issue: { field: ListingPublishField | 'review'; message: string }) {
    replace(card.id, current => ({ ...current, confirmed: false, error: issue.message }));
    setInvalid({ cardId: card.id, field: issue.field });
    const node = fieldNodes.current.get(`${card.id}:${issue.field}`) ?? fieldNodes.current.get(`shared:${issue.field}`);
    node?.scrollIntoView?.({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
    node?.focus({ preventScroll: true });
    // Bounded visual attention; keep the persistent outline and accessible
    // error when animations are unavailable or reduced motion is requested.
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      node?.animate?.([{ opacity: 1 }, { opacity: 0.45 }, { opacity: 1 }], { duration: 480, iterations: 3 });
  }
  function confirmCard(card: Card) {
    if (actionsLocked || localDrafts.get(card.id)?.conflict || busyRef.current || savingIds.current.size || card.saving || card.published) return;
    if (card.confirmed) { replace(card.id, current => ({ ...current, confirmed: false })); return; }
    const issue = firstListingPublishIssue(card, card.id, details);
    if (issue) { showIssue(card, issue); return; }
    setInvalid(null);
    replace(card.id, current => ({ ...current, confirmed: true, error: '' }));
  }

  async function requestAi(id: string): Promise<boolean> {
    if (draftOperation.current || savingIds.current.size) return false;
    try {
      if(!await localDrafts.flush(id))return false;
      const state = parseAiState(await api<unknown>(token!, `/listing-media/${id}/ai-draft`, { method: 'POST' }), id);
      replace(id, card => !card.publishing && !card.published ? applyAi(card, state) : card);
      return true;
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'LISTING_AI_UNAVAILABLE') setAiAvailable(false);
      const limit = error instanceof ApiFailure && error.code === 'LISTING_AI_RETRY_LIMIT';
      replace(id, card => ({ ...card, ...(limit ? { aiRetryLimit: true } : {}),
        error: limit ? '這張照片已經辨識 3 次都沒有成功，請自己填寫商品資料。' : (error as Error).message }));
      return !(error instanceof ApiFailure && error.code === 'LISTING_AI_UNAVAILABLE');
    }
  }

  async function uploadFiles(files: FileList | null) {
    if (!files || actionsLocked || busyRef.current || savingIds.current.size || draftOperation.current) return;
    if (cards.filter(card => !card.published).length + files.length > 12) { setMessage('一次最多處理 12 件商品。'); return; }
    busyRef.current = true; setBusy(true); setMessage('');
    const epoch = lifetime.current;
    let aiCanQueue = aiAvailable !== false;
    try {
      for (const [index, file] of Array.from(files).entries()) {
        if (epoch !== lifetime.current) break;
        let prepared: File;
        try { prepared = await prepareListingUploadFile(file); }
        catch (error) { setMessage(`第 ${index + 1} 張照片無法處理：${(error as Error).message}；後續照片尚未上傳。`); break; }
        if (epoch !== lifetime.current) break;
        let raw: string;
        try { raw = await photoUploadJournal(prepared); await privatePendingStore.save(photoJournalKey.current, raw); }
        catch { if (epoch === lifetime.current) { setStorageError(true); setMessage('無法在此瀏覽器安全記錄上傳進度；照片尚未送出，請確認瀏覽器儲存空間後重試。'); } break; }
        if (epoch !== lifetime.current) break;
        setPhotoPending(raw); setPhotoCleanup(false); photoConfirmed.current = null;
        try {
          const result = await sendPhotoUpload(token, raw, userId, prepared, privatePendingStore, photoJournalKey.current, () => epoch === lifetime.current);
          if (epoch !== lifetime.current || !await finishPhotoUpload(raw, result, epoch)) break;
          if (result.state !== 'STORED' || !result.media || result.media.listingId !== null || result.media.wishItemId !== null) break;
          if (aiCanQueue) aiCanQueue = await requestAi(result.media.id);
        } catch (error) {
          if (epoch === lifetime.current) setMessage(`第 ${index + 1} 張照片的原上傳仍待確認：${(error as Error).message}。請先查核，後續照片尚未上傳。`);
          break;
        }
      }
    } finally { if (epoch === lifetime.current) { busyRef.current = false; setBusy(false); } }
  }

  async function save(card: Card): Promise<boolean> {
    if (card.unavailable || card.saving || card.published || savingIds.current.size || draftOperation.current) return false;
    const epoch = lifetime.current;
    savingIds.current.add(card.id);
    replace(card.id, current => ({ ...current, saving: true, error: '' }));
    const draft = { clientListingId: card.clientListingId, form: card.form, touched: card.touched };
    let raw = '';
    try {
      localDrafts.stage(card.id,{clientListingId:card.clientListingId,form:card.form,touched:card.touched});
      if(!await localDrafts.flush(card.id)){replace(card.id,current=>({...current,saving:false,error:'本機草稿尚未保存或後台版本已變更；請先核對，尚未送出。'}));return false;}
      if(epoch!==lifetime.current)return false;
      raw = await sellerDraftJournal(card.id, card.version, draft);
      await privatePendingStore.save(draftKey.current, raw);
      if (epoch !== lifetime.current) return false;
      draftOperation.current = raw; setDraftPending(raw); setDraftInFlight(true); setDraftCleanup(false); setDraftDecision(false); draftOutcomeApplied.current = false;
      const result = await sendSellerDraftOperation(token, raw, userId, privatePendingStore, draftKey.current, () => epoch === lifetime.current);
      return epoch === lifetime.current && await finishSellerDraft(raw, result, epoch);
    } catch (error) {
      if (epoch !== lifetime.current) return false;
      replace(card.id, current => ({ ...current, saving: false, error: draftConfirmed.current
        ? '後台原草稿結果已確認；本機文字尚未安全保存，請先複製並重讀本機草稿。' : draftOperation.current
        ? '原草稿儲存結果待確認；先查核，不要改送另一份內容。' : '尚未送出草稿；無法安全記錄原操作。' }));
      setMessage(draftConfirmed.current ? '後台原草稿結果已確認，但本機文字尚未安全保存；請先複製並重讀本機草稿，沒有再次送出。' : draftOperation.current ? `原草稿儲存結果待確認：${(error as Error).message}。保留未送出的修改，不會自動重送。` : `草稿尚未送出：${(error as Error).message}`);
      return false;
    } finally { savingIds.current.delete(card.id); if (epoch === lifetime.current) setDraftInFlight(false); }
  }

  async function finishSellerDraft(raw: string, result: SellerDraftResult, epoch: number, choice?: 'server' | 'local') {
    const journal = await parseSellerDraftJournal(raw);
    if (epoch !== lifetime.current) return false;
    draftConfirmed.current = result; setDraftCancel(false);
    const media = result.media;
    const available = !!media && media.listingId === null && media.wishItemId === null && media.capturePurpose === 'BATCH_ITEM';
    if (available && !result.current && !choice && !draftOutcomeApplied.current) {
      replace(journal.mediaId, card => ({ ...card, saving: false }));
      setDraftCleanup(false); setDraftDecision(true);
      setMessage(result.state === 'APPLIED' ? '原草稿已儲存，但後台已有較新版本；請比較後選擇，沒有覆蓋最新內容。' : result.state === 'ABANDONED' ? '原儲存已安全取消，修改仍保留；請選擇接下來保留哪一份內容。' : '草稿版本衝突；原操作沒有覆蓋後台最新內容。請比較後再決定。');
      return false;
    }
    setDraftCleanup(true); setDraftDecision(false);
    if (!draftOutcomeApplied.current) {
      if (!available) {
        replace(journal.mediaId,card=>({...card,unavailable:true,saving:false,confirmed:false}));
        setMessage('原草稿操作已查核；照片已移除、轉作其他用途或刊登，不能再修改這份私人草稿。請到我的商品查看。');
      } else {
        await localDrafts.acknowledge(journal.mediaId,media!.sellerDraftVersion,media!.sellerDraft,choice==='server'?'server':'keep');
        if(epoch!==lifetime.current)return false;
        replace(journal.mediaId, card => choice === 'server' ? { ...card, ...(media!.sellerDraft ?? { clientListingId: crypto.randomUUID(), form: emptyListingDraft(), touched: {} }), version: media!.sellerDraftVersion, saving: false, dirty: !media!.sellerDraft, confirmed: false, error: '' }
          : { ...card, version: media!.sellerDraftVersion, saving: false, dirty: choice === 'local' || !sameSellerContent(card, journal.draft), confirmed: choice ? false : card.confirmed, error: '' });
        setMessage(choice === 'server' ? '已採用後台最新草稿；沒有重新送出。' : choice === 'local' ? '已保留你的修改並核對最新版本；尚未重新儲存，請逐欄比較後明確保存。' : '私人草稿已確認儲存；若儲存期間有新修改，仍保留在欄位中，請再儲存。');
      }
      draftOutcomeApplied.current = true;
    }
    let cleared = false;
    try { cleared = await privatePendingStore.clear(draftKey.current, raw); } catch { /* Preserve acknowledged truth. */ }
    if (epoch !== lifetime.current) return false;
    if (!cleared) { setMessage('草稿結果已確認，瀏覽器紀錄待安全清理；請重試清理，不會再次儲存。'); return false; }
    draftOperation.current = ''; setDraftPending(''); setDraftCleanup(false); draftConfirmed.current = null;
    return available && result.current && !choice;
  }

  async function reconcileSellerDraft(mode: 'read' | 'retry' | 'abandon' | 'cleanup' | 'server' | 'local') {
    if (busyRef.current || !draftOperation.current) return;
    const raw = draftOperation.current, epoch = lifetime.current;
    busyRef.current = true; setBusy(true);
    try {
      const result = mode === 'cleanup' || mode === 'server' || mode === 'local' ? draftConfirmed.current!
        : mode === 'retry' ? await sendSellerDraftOperation(token, raw, userId, privatePendingStore, draftKey.current, () => epoch === lifetime.current)
        : mode === 'abandon' ? await abandonSellerDraftOperation(token, raw, userId, () => epoch === lifetime.current)
        : await readSellerDraftOperation(token, raw, userId);
      if (epoch === lifetime.current) await finishSellerDraft(raw, result, epoch, mode === 'server' || mode === 'local' ? mode : undefined);
    } catch (error) { if (epoch === lifetime.current) setMessage(draftConfirmed.current?'後台原草稿結果已確認，但本機文字尚未安全保存；請先複製並重讀本機草稿，沒有再次送出。':`原草稿仍需查核：${(error as Error).message}。沒有自動重送或丟棄你的修改。`); }
    finally { if (epoch === lifetime.current) { busyRef.current = false; setBusy(false); } }
  }

  function saveOnBlur(card: Card, event: FocusEvent<HTMLElement>) {
    // Publish/save buttons perform their own flush. Avoid racing a blur save
    // against that explicit action; navigation and moving fields still save.
    if (!locked && !busyRef.current && card.dirty && !(event.relatedTarget instanceof HTMLElement && event.relatedTarget.closest('button, [data-batch-review]'))) void save(card);
  }

  async function applyConfirmed(raw: string, result: ListingCreationResult, epoch: number) {
    const journal = await parseListingCreationJournal(raw);
    if (epoch !== lifetime.current) return;
    const ids = journal.payload.mediaIds as string[];
    setCards(old => old.map(card => ids.includes(card.id) ? result.state === 'CREATED'
      ? { ...card, publishing: false, published: true, dirty: false, error: '' }
      : { ...card, clientListingId: crypto.randomUUID(), publishing: false, confirmed: false, dirty: true, error: '' } : card));
    setMessage(result.state === 'ABANDONED'
      ? '後台已安全取消原刊登，延遲請求也不會重建商品。照片仍是私人草稿，重新核對後才能建立新的刊登。'
      : result.listing === null ? '原刊登已確認；該商品後來已刪除，不會重新建立。'
      : `原刊登已確認；目前狀態：${({ ACTIVE: '在售', RESERVED: '已保留', SOLD: '已售出', REMOVED: '已移除', EXPIRED: '已失效', DRAFT: '草稿', PENDING_CONFIRMATION: '待確認' } as const)[result.listing.status]}。最新資料請到「我的商品」查看。`);
  }

  async function finishCreation(raw: string, result: ListingCreationResult, epoch: number) {
    if (epoch !== lifetime.current) return false;
    const alreadyConfirmed = confirmedResult.current !== null;
    confirmedResult.current = result; setCleanupOnly(true); setCancelConfirm(false);
    if (!alreadyConfirmed) await applyConfirmed(raw, result, epoch);
    if (epoch !== lifetime.current) return false;
    let cleared = false;
    try {
      if(result.state==='CREATED'){const journal=await parseListingCreationJournal(raw);for(const id of journal.payload.mediaIds as string[])await localDrafts.remove(id);}
      cleared = await privatePendingStore.clear(journalKey.current, raw);
    }
    catch { /* A verified server result does not imply browser cleanup worked. */ }
    if (epoch !== lifetime.current) return false;
    if (!cleared) {
      setMessage('後台結果已確認，但瀏覽器紀錄未能安全清理，或另一分頁已變更紀錄。請重試清理或重新讀取；不會再次送出刊登。');
      return false;
    }
    setPending(''); setCleanupOnly(false); confirmedResult.current = null;
    return result.state === 'CREATED';
  }

  async function checkLegacy(previous: string, epoch: number) {
    // A plaintext legacy entry has no backend namespace. Do not import it,
    // retransmit it, cancel it, or erase it under the newly signed-in account.
    // Only a matching receipt read from this authenticated backend can unlock.
    const raw = await listingCreationJournal(previous);
    const result = await readListingCreation(token, raw, userId);
    if (epoch !== lifetime.current) return;
    await applyConfirmed(raw, result, epoch);
    if (epoch !== lifetime.current) return;
    setLegacyVerified(true);
  }

  async function commitReviewedCard(card: Card, body: string, epoch: number): Promise<boolean> {
    if(!await localDrafts.flush(card.id)){replace(card.id,current=>({...current,error:'本機草稿或共同設定尚未保存，或後台版本已變更；請先核對，尚未刊登。'}));return false;}
    if(epoch!==lifetime.current)return false;
    // Freeze the reviewed card before any await: a late AI poll must not
    // replace the fields on screen while this exact confirmed body is sent.
    replace(card.id, current => ({ ...current, form: card.form, touched: card.touched,
      ai: card.ai, draft: card.draft, publishing: true, error: '' }));
    if (card.dirty && !await save(card)) {
      replace(card.id, current => ({ ...current, publishing: false }));
      return false;
    }
    if (epoch !== lifetime.current) return false;
    let raw: string;
    try {
      raw = await listingCreationJournal(body);
      await privatePendingStore.save(journalKey.current, raw);
    }
    catch {
      if (epoch !== lifetime.current) return false;
      setStorageError(true);
      replace(card.id, current => ({ ...current, publishing: false,
        error: '此瀏覽器無法安全記錄刊登操作；商品尚未送出。請允許網站儲存空間後重試。' }));
      return false;
    }
    if (epoch !== lifetime.current) return false;
    setPending(raw); setCleanupOnly(false); confirmedResult.current = null;
    try {
      const result = await sendListingCreation(token, raw, userId, privatePendingStore, journalKey.current, () => epoch === lifetime.current);
      return await finishCreation(raw, result, epoch);
    } catch (error) {
      if (epoch !== lifetime.current) return false;
      // Even a rejected request must not clear a concurrent operation's
      // journal. Resolve an immutable terminal receipt before editing again.
      replace(card.id, current => ({ ...current, publishing: false, error: `刊登結果待確認：${(error as Error).message}` }));
      setMessage('請先確認上一筆刊登結果；系統不會用新識別碼重複建立商品。');
      return false;
    }
  }

  async function publishReviewed(selected: Card[]) {
    if (busyRef.current || actionsLocked || draftOperation.current || savingIds.current.size || !selected.length ||
      selected.some(card => card.published || card.publishing || card.saving || savingIds.current.has(card.id))) return;
    // Validate and freeze the entire reviewed set before showing confirmation.
    // Publication is sequential: a failed or unknown item stops the next item.
    const requests: { card: Card; body: string }[] = [];
    for (const card of selected) {
      const issue = firstListingPublishIssue(card, card.id, details);
      if (issue) { showIssue(card, issue); return; }
      if (!card.confirmed) { showIssue(card, { field: 'review', message: '請先逐欄確認這件商品的照片、內容及售價。' }); return; }
      requests.push({ card, body: JSON.stringify(buildPublishedListing(card, card.id, details)) });
    }
    const title = selected.length === 1 ? `「${selected[0].form.title}」` : `已逐件確認的 ${selected.length} 件商品`;
    if (!window.confirm(`確定公開刊登${title}？商品資訊及照片將公開；${details.consent ? '會在地圖顯示大約位置，到這次刊登結束為止。' : '這次不在地圖顯示；仍可刊登及分享。'}`)) return;
    busyRef.current = true; setBusy(true); setInvalid(null); setMessage('');
    const epoch = lifetime.current;
    let completed = 0;
    try {
      for (const request of requests) {
        if (epoch !== lifetime.current) return;
        if (!await commitReviewedCard(request.card, request.body, epoch)) {
          if (epoch === lifetime.current && completed) setMessage(`已確認刊登 ${completed} 件；本件未完成或結果待確認，後續 ${requests.length - completed - 1} 件尚未送出。請先處理提示。`);
          return;
        }
        completed++;
      }
      if (epoch === lifetime.current) setMessage(selected.length === 1 ? '商品刊登已確認。其他照片仍是私人草稿。' : `已確認刊登 ${completed} 件商品。未勾選的照片仍是私人草稿。`);
    } finally { if (epoch === lifetime.current) { busyRef.current = false; setBusy(false); } }
  }

  async function reconcile(mode: 'read' | 'retry' | 'abandon' | 'cleanup' = 'read') {
    if (!pending || busyRef.current) return;
    busyRef.current = true; setBusy(true);
    const epoch = lifetime.current, raw = pending;
    try {
      if (cleanupOnly && mode !== 'cleanup' || !cleanupOnly && mode === 'cleanup') return;
      const result = mode === 'cleanup' ? confirmedResult.current!
        : mode === 'retry' ? await sendListingCreation(token, raw, userId, privatePendingStore, journalKey.current, () => epoch === lifetime.current)
        : mode === 'abandon' ? await abandonListingCreation(token, raw, userId, () => epoch === lifetime.current)
        : await readListingCreation(token, raw, userId);
      if (epoch === lifetime.current) await finishCreation(raw, result, epoch);
    } catch (error) {
      if (epoch === lifetime.current) setMessage(error instanceof ApiFailure && error.status === 404
        ? '後台尚無已確認的原操作回執；這不代表延遲刊登不會完成。可再查核、明確重試同一刊登，或安全取消原操作。'
        : `前次刊登仍待確認：${(error as Error).message}。不會自動重新刊登。`);
    } finally { if (epoch === lifetime.current) { busyRef.current = false; setBusy(false); } }
  }

  async function remove(id: string) {
    const card=cardsRef.current.find(item=>item.id===id);
    if (!card || card.unavailable || busyRef.current || actionsLocked || removalOperation.current || draftOperation.current || savingIds.current.size || !window.confirm('確定刪除這張尚未刊登的私人商品照片及其私人草稿？若後台已有較新版本，會先阻止移除。')) return;
    const epoch=lifetime.current; busyRef.current=true;setBusy(true);
    let raw='',persisted=false;
    try {
      if(!await localDrafts.flush(id)){setMessage('本機草稿尚未保存或版本已變更；請先核對，尚未送出移除。');return;}
      if(epoch!==lifetime.current)return;
      raw=await photoRemovalJournal(id,card.version);
      await privatePendingStore.save(removalKey.current,raw);persisted=true;
      if(epoch!==lifetime.current)return;
      removalOperation.current=raw;setRemovalPending(raw);removalConfirmed.current=null;setRemovalDecision(false);setRemovalCleanup(false);
      await finishPhotoRemoval(raw,await sendPhotoRemoval(token,raw,userId,privatePendingStore,removalKey.current,()=>epoch===lifetime.current),epoch);
    } catch {
      if(epoch!==lifetime.current)return;
      if(persisted){removalOperation.current=raw;setRemovalPending(raw);if(removalConfirmed.current){setRemovalCleanup(true);setMessage('原移除回執已確認，但目前清單尚未同步；請只讀查核，不要重送。');}else setMessage('私人照片移除結果尚未確認；可能已移除，請查核原回執，不會自動重送。');}
      else {setStorageError(true);setMessage('無法安全保存移除紀錄；尚未送出移除，請重試讀取安全紀錄。');}
    } finally {if(epoch===lifetime.current){busyRef.current=false;setBusy(false);}}
  }
  async function finishPhotoRemoval(raw:string,result:PhotoRemovalResult,epoch:number,close=false) {
    if(epoch!==lifetime.current)return;
    const journal=await parsePhotoRemovalJournal(raw);if(epoch!==lifetime.current)return;
    removalConfirmed.current=result;setRemovalCancel(false);
    if(['CONFLICT','UNAVAILABLE'].includes(result.state)&&!close){setRemovalDecision(true);setMessage('原移除未套用；照片草稿已更新、使用中或不再可用。請比較目前狀態，沒有重新移除。');return;}
    setRemovalDecision(false);setRemovalCleanup(true);
    if(result.state==='REMOVED') {
      await localDrafts.remove(journal.mediaId);if(epoch!==lifetime.current)return;
      setCards(old=>old.filter(card=>card.id!==journal.mediaId));
      const current=await reload();if(epoch!==lifetime.current)return;
      if(current.some(card=>card.id===journal.mediaId)){setMessage('原移除回執已確認，但私人清單仍包含該照片；請重讀查核，不會再次移除。');return;}
      setMessage(result.cleanupPending?'私人照片與草稿已從使用清單移除；檔案清理仍待後台完成。':'私人照片移除已確認，檔案清理已完成。');
    } else if(close) {
      const usable=!!result.media&&result.media.listingId===null&&result.media.wishItemId===null&&result.media.capturePurpose==='BATCH_ITEM';
      if(usable)await localDrafts.acknowledge(journal.mediaId,result.media!.sellerDraftVersion,result.media!.sellerDraft);
      if(epoch!==lifetime.current)return;
      replace(journal.mediaId,card=>({...card,version:usable?result.media!.sellerDraftVersion:card.version,unavailable:!usable,confirmed:false,error:usable?'已核對目前版本，保留本頁修改；若要移除，須重新明確確認。':'照片已不在可編輯的私人清單；文字保留供複製，請到我的商品核對。'}));
      setMessage('已關閉原移除，保留本頁文字；沒有再次送出移除。');
    } else setMessage('原移除已安全停止；不會刪照片或撤回已完成的移除。');
    try {
      await privatePendingStore.clear(removalKey.current,raw);
      const remaining=await privatePendingStore.get(removalKey.current);
      if(epoch!==lifetime.current)return;
      removalOperation.current=remaining??'';setRemovalPending(remaining??'');
      setRemovalCleanup(false);removalConfirmed.current=null;
      if(remaining)setMessage('原移除已確認；另一份移除紀錄仍待查核，不會自動重送。');
    } catch {if(epoch===lifetime.current)setMessage('原移除結果已確認，但本機紀錄尚未清理；請只重試清理，不要重送。');}
  }
  async function reconcileRemoval(mode:'read'|'retry'|'abandon'|'cleanup'|'close') {
    const raw=removalOperation.current;if(busyRef.current||!raw)return;
    const epoch=lifetime.current;busyRef.current=true;setBusy(true);setRemovalCancel(false);
    try{
      const result=mode==='cleanup'||mode==='close'?removalConfirmed.current!:mode==='retry'?await sendPhotoRemoval(token,raw,userId,privatePendingStore,removalKey.current,()=>epoch===lifetime.current):mode==='abandon'?await abandonPhotoRemoval(token,raw,userId,()=>epoch===lifetime.current):await readPhotoRemoval(token,raw,userId);
      if(!result)throw new Error();
      await finishPhotoRemoval(raw,result,epoch,mode==='close'||mode==='cleanup');
    }catch{if(epoch===lifetime.current){
      if(removalConfirmed.current){setRemovalCleanup(true);setMessage('原移除回執已確認，但目前清單尚未同步；請只重試查核與清理，不要重送。');}
      else setMessage('原移除結果仍待查核；不會刪除新照片、改用新識別碼或自動重送。');
    }}
    finally{if(epoch===lifetime.current){busyRef.current=false;setBusy(false);}}
  }

  async function chooseLocalDraft(id:string,choice:'keep'|'server') {
    const entry=localDrafts.get(id),latest=entry?.latest;if(!entry||!latest||busyRef.current||pendingRef.current||localDrafts.failed)return;
    const epoch=lifetime.current;busyRef.current=true;setBusy(true);
    try{await localDrafts.acknowledge(id,latest.version,latest.serverDraft,choice);if(epoch!==lifetime.current)return;
      const restored=localDrafts.get(id)!.value.draft;
      replace(id,card=>({...card,...restored,version:latest.version,serverDraft:latest.serverDraft,confirmed:false,dirty:choice==='keep'||!latest.serverDraft,error:''}));
      setMessage(choice==='keep'?'已保留本機修改並採用目前版本；沒有送出，請逐欄核對後再儲存。':'已採用後台目前草稿；沒有送出保存或刊登。');
    }catch{if(epoch===lifetime.current)setMessage('本機草稿未能安全更新，文字仍保留；沒有送出。');}
    finally{if(epoch===lifetime.current){busyRef.current=false;setBusy(false);}}
  }
  async function rereadLocalDrafts(){
    if(busyRef.current||!window.confirm('重新讀取這個瀏覽器目前保存的草稿，會取代本頁尚未保存的文字。請先複製要保留的內容。確定重新讀取？'))return;
    await localDrafts.flush();
    if(!localAlive.current)return;
    localSession.current=new ListingComposerDrafts(API_URL,userId,privatePendingStore,()=>{if(localAlive.current)setLocalTick(tick=>tick+1);});setDetails(emptyDetails);setLocalTick(tick=>tick+1);
  }
  async function discardLocalText(id:string){
    if(busyRef.current||pendingRef.current||!window.confirm('只捨棄此瀏覽器的這份文字草稿；不刪後台照片、商品或私人草稿。確定捨棄？'))return;
    try{await localDrafts.remove(id);if(localAlive.current){setCards(old=>old.filter(card=>card.id!==id));setMessage('已捨棄此瀏覽器的文字草稿；後台內容沒有變更。');}}
    catch{if(localAlive.current)setMessage('本機草稿已變更或無法清理，仍保留文字；沒有更動後台。');}
  }

  async function finishPhotoUpload(raw: string, result: PhotoUploadResult, epoch: number) {
    if (epoch !== lifetime.current) return false;
    photoConfirmed.current = result; setPhotoCleanup(true); setPhotoCancel(false);
    if (result.state === 'STORED' && result.media && result.media.listingId === null && result.media.wishItemId === null) {
      const recovered = await reload();
      if (epoch !== lifetime.current) return false;
      if (!recovered.some(card => card.id === result.media!.id)) { setMessage('照片原上傳已確認，但私人清單尚未同步。請再查核，不會重新上傳。'); return false; }
    }
    let cleared = false;
    try { cleared = await privatePendingStore.clear(photoJournalKey.current, raw); } catch { /* Keep confirmed result, never resend for cleanup. */ }
    if (epoch !== lifetime.current) return false;
    if (!cleared) { setMessage('照片原結果已確認，但瀏覽器紀錄未能安全清理。請重試清理或重新讀取，不會重新上傳。'); return false; }
    setPhotoPending(''); setPhotoCleanup(false); photoConfirmed.current = null;
    setMessage(result.state === 'ABANDONED' ? '原上傳已安全取消；延遲請求不會重建照片。可重新選擇要上傳的商品。'
      : !result.media ? '原上傳已確認；照片後來已移除，不會重新建立。'
      : result.media.listingId !== null || result.media.wishItemId !== null ? '原上傳已確認；照片已被商品或願望使用，請到對應清單管理。'
      : '原照片上傳已確認並恢復私人草稿；尚未公開刊登。');
    return true;
  }

  async function reconcilePhoto(mode: 'read' | 'abandon' | 'cleanup', file?: File) {
    if (!photoPending || busyRef.current || photoCleanup && (mode !== 'cleanup' || file)) return;
    busyRef.current = true; setBusy(true);
    const epoch = lifetime.current, raw = photoPending;
    try {
      const result = file ? await sendPhotoUpload(token, raw, userId, await prepareListingUploadFile(file), privatePendingStore, photoJournalKey.current, () => epoch === lifetime.current)
        : mode === 'cleanup' ? photoConfirmed.current! : mode === 'abandon' ? await abandonPhotoUpload(token, raw, userId, () => epoch === lifetime.current)
        : await readPhotoUpload(token, raw, userId);
      if (epoch === lifetime.current) await finishPhotoUpload(raw, result, epoch);
    } catch (error) {
      if (epoch === lifetime.current) setMessage(error instanceof ApiFailure && error.status === 404
        ? '後台尚無原上傳回執，不能推定照片未保存。可再查核、選回完全相同照片重試，或安全取消。'
        : `照片原操作仍待確認：${(error as Error).message}。沒有自動重傳。`);
    } finally { if (epoch === lifetime.current) { busyRef.current = false; setBusy(false); } }
  }

  return <div className="mx-auto max-w-4xl space-y-6 pb-8 text-stone-800">
    <div className="rounded-3xl bg-white p-6 shadow-sm sm:p-8">
      <p className="text-sm font-semibold tracking-widest text-orange-600">商品刊登 · Beta</p>
      <h1 className="mt-2 text-3xl font-semibold">連拍上架，逐件確認再發布</h1>
      <p className="mt-3 text-sm leading-6 text-stone-600">一次上傳多張商品照，先存成私人草稿；AI 開放時會逐件產生商品資訊與參考價。請確認真實狀況及售價後才公開刊登。</p>
      {aiAvailable === false && <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">此帳號的 AI 辨識尚未開放。照片仍可私密上傳、手動填寫並刊登；不會進入 AI 隊列。</p>}
      {/* Told before uploading: the photo AI is overloaded or unreachable, and the photos are still kept. */}
      {aiAvailable !== false && aiStatus.listingPhoto && <p role="alert" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900">{aiNoticeText('listingPhoto', aiStatus.listingPhoto)}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <Link to="/sell/manual" className="inline-flex min-h-11 items-center rounded-2xl border border-stone-300 px-5 py-3 text-sm font-semibold">手動填寫／儲存商品草稿</Link>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl bg-stone-900 px-5 py-3 text-sm font-semibold text-white"><Camera size={18} />拍一件
          <input aria-label="拍一件商品" className="sr-only" type="file" accept="image/*" capture="environment" disabled={actionsLocked || aiStatusPending || cards.filter(card => !card.published).length >= 12} onChange={event => { void uploadFiles(event.target.files); event.target.value = ''; }} /></label>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl border border-stone-300 px-5 py-3 text-sm font-semibold"><ImagePlus size={18} />批次選照片
          <input aria-label="批次選擇商品照片" className="sr-only" type="file" accept="image/*" multiple disabled={actionsLocked || aiStatusPending || cards.filter(card => !card.published).length >= 12} onChange={event => { void uploadFiles(event.target.files); event.target.value = ''; }} /></label>
      </div>
      <p className="mt-3 text-xs text-stone-500">可重複拍照；單次最多 12 件。大張照片會先在瀏覽器縮放至 5MB 以下；支援的相片格式依瀏覽器而定。上傳後仍保持私人狀態。</p>
      {cards.filter(card => !card.published).length >= 12 && <p role="status" className="mt-2 text-sm text-amber-800">目前有 {cards.filter(card => !card.published).length} 件私人草稿；請先確認刊登或移除部分照片，再新增商品。</p>}
    </div>

    {storageError && <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm"><p>安全刊登紀錄暫時無法使用，已暫停修改與發布。</p><button className="mt-3 min-h-11 rounded-xl border px-4 py-2" disabled={busy} onClick={() => setReadTick(value => value + 1)}>重試讀取安全紀錄</button></div>}
    {legacy && <div role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm"><p className="font-semibold">{legacyVerified ? '舊版刊登紀錄已核對' : '舊版刊登紀錄需要核對'}</p><p className="mt-1">舊紀錄未標示後台網站，不會匯入、重送、取消或刪除。{legacyVerified ? '本帳號原操作回執已確認，可繼續使用。' : '僅查詢目前帳號與後台的原操作；未核對前暫停刊登。'}</p>{!legacyVerified && <button className="mt-3 min-h-11 rounded-xl border px-4 py-2" disabled={busy} onClick={() => setReadTick(value => value + 1)}>只讀核對舊版紀錄</button>}<Link to="/my-listings" className="ml-3 inline-block py-3 text-blue-700 underline">查看我的商品</Link></div>}
    {pending && <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm"><p className="font-semibold">{cleanupOnly ? '刊登結果已確認，紀錄待清理' : '前次刊登結果尚未確認'}</p><p className="mt-1">{cleanupOnly ? '不會再次送出刊登。只清理完全相符的瀏覽器紀錄；另一分頁的操作不會被刪除。' : '查核只讀取原操作，不會重新刊登。重試使用完全相同的內容與識別碼。'}</p>
      <div className="mt-3 flex flex-wrap gap-3">{cleanupOnly ? <><button className="min-h-11 rounded-xl bg-amber-900 px-4 py-2 text-white" disabled={busy} onClick={() => void reconcile('cleanup')}>重試安全清理紀錄</button><button className="min-h-11 rounded-xl border px-4 py-2" disabled={busy} onClick={() => setReadTick(value => value + 1)}>重新讀取目前紀錄</button></> : <><button className="min-h-11 rounded-xl bg-amber-900 px-4 py-2 text-white" disabled={busy} onClick={() => void reconcile('read')}>查核原刊登結果</button><button className="min-h-11 rounded-xl border px-4 py-2" disabled={busy} onClick={() => void reconcile('retry')}>重試同一刊登</button><button className="min-h-11 rounded-xl border border-red-300 px-4 py-2 text-red-800" disabled={busy} onClick={() => setCancelConfirm(true)}>安全取消原操作</button></>}</div>
      {cancelConfirm && !cleanupOnly && <div className="mt-4 rounded-xl border border-red-200 bg-white p-3"><p>只取消尚未完成的原操作；若後台已刊登，會回報原商品，不會下架。照片不會刪除。確定取消？</p><button className="mt-3 min-h-11 rounded-xl bg-red-800 px-4 py-2 text-white" disabled={busy} onClick={() => void reconcile('abandon')}>確認安全取消</button><button className="ml-3 min-h-11 rounded-xl border px-4 py-2" disabled={busy} onClick={() => setCancelConfirm(false)}>返回查核</button></div>}
    </div>}
    {photoLegacy && <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm"><p className="font-semibold">舊版照片上傳紀錄需要確認來源</p><p className="mt-1">舊紀錄沒有後台網站與原照片摘要，無法安全認定歸屬。已保留原紀錄，不匯入、不重送、不取消或刪除；請先查看原私人照片與我的商品，聯絡客服協助核對。</p><Link to="/my-listings" className="inline-block py-3 text-blue-700 underline">查看我的商品</Link></div>}
    {photoPending && <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm"><p className="font-semibold">{photoCleanup ? '照片結果已確認，紀錄待清理' : '原照片上傳結果待確認'}</p><p className="mt-1">先只讀查核原照片，不會重新上傳。重試須選回同一張照片並核對內容摘要，不能用另一張照片取代。</p><div className="mt-3 flex flex-wrap gap-3">
      {photoCleanup ? <><button className="min-h-11 rounded-xl bg-amber-900 px-4 py-2 text-white" disabled={busy} onClick={() => void reconcilePhoto('cleanup')}>重試照片安全清理</button><button className="min-h-11 rounded-xl border px-4 py-2" disabled={busy} onClick={() => setReadTick(value => value + 1)}>重新讀取目前照片紀錄</button></> : <><button className="min-h-11 rounded-xl bg-amber-900 px-4 py-2 text-white" disabled={busy} onClick={() => void reconcilePhoto('read')}>查核原照片上傳</button><label className="inline-flex min-h-11 cursor-pointer items-center rounded-xl border px-4 py-2">選回同一張照片重試<input aria-label="重試原照片上傳" className="sr-only" type="file" accept="image/*" disabled={busy} onChange={event => { const file = event.target.files?.[0]; if(file)void reconcilePhoto('read', file); event.target.value = ''; }} /></label><button className="min-h-11 rounded-xl border border-red-300 px-4 py-2 text-red-800" disabled={busy} onClick={() => setPhotoCancel(true)}>安全取消原上傳</button></>}
      </div>{photoCancel && !photoCleanup && <div className="mt-4 rounded-xl border border-red-200 bg-white p-3"><p>只阻止尚未完成的原上傳。若已保存，會回報原照片，不會刪除它。確定取消？</p><button className="mt-3 min-h-11 rounded-xl bg-red-800 px-4 py-2 text-white" disabled={busy} onClick={() => void reconcilePhoto('abandon')}>確認安全取消上傳</button><button className="ml-3 min-h-11 rounded-xl border px-4 py-2" disabled={busy} onClick={() => setPhotoCancel(false)}>返回照片查核</button></div>}
    </div>}
    {draftPending && !draftInFlight && <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm">
      <p className="font-semibold">{draftDecision ? '私人草稿需要比較版本' : draftCleanup ? '草稿結果已確認，紀錄待清理' : '原私人草稿儲存結果待確認'}</p>
      <p className="mt-1">你的原內容已安全保留；重開只讀查核，不會自動覆蓋後台或建立另一份儲存。</p>
      {draftDecision && <div className="mt-3 rounded-xl bg-white p-3"><p className="font-semibold">後台最新草稿（版本 {draftConfirmed.current?.media?.sellerDraftVersion}）</p><p>商品名稱：{draftConfirmed.current?.media?.sellerDraft?.form.title || '未填寫'}</p><p className="whitespace-pre-wrap">商品說明：{draftConfirmed.current?.media?.sellerDraft?.form.description || '未填寫'}</p><p>品牌：{draftConfirmed.current?.media?.sellerDraft?.form.brand || '未填寫'} · 分類：{listingCategories.find(([key]) => key === draftConfirmed.current?.media?.sellerDraft?.form.category)?.[1] || '未填寫'} · 狀態：{draftConfirmed.current?.media?.sellerDraft?.form.condition === 'NEW' ? '全新' : draftConfirmed.current?.media?.sellerDraft?.form.condition === 'USED' ? '二手' : '未填寫'}</p><p>售價：TWD {draftConfirmed.current?.media?.sellerDraft?.form.price || '未填寫'}</p><p className="mt-2">下方欄位保留你的修改；請選擇要保留的版本。</p></div>}
      <div className="mt-3 flex flex-wrap gap-3">
        {draftDecision ? <><button disabled={busy} className="min-h-11 rounded-xl border px-4 py-2" onClick={() => void reconcileSellerDraft('server')}>採用後台最新草稿</button><button disabled={busy} className="min-h-11 rounded-xl border px-4 py-2" onClick={() => void reconcileSellerDraft('local')}>保留我的修改，稍後再儲存</button></> : draftCleanup ? <><button disabled={busy} className="min-h-11 rounded-xl border px-4 py-2" onClick={() => void reconcileSellerDraft('cleanup')}>重試草稿安全清理</button><button disabled={busy} className="min-h-11 rounded-xl border px-4 py-2" onClick={() => setReadTick(n => n + 1)}>重新讀取草稿紀錄</button></> : <><button disabled={busy} className="min-h-11 rounded-xl border px-4 py-2" onClick={() => void reconcileSellerDraft('read')}>查核原草稿儲存</button><button disabled={busy} className="min-h-11 rounded-xl border px-4 py-2" onClick={() => void reconcileSellerDraft('retry')}>重試完全相同草稿</button><button disabled={busy} className="min-h-11 rounded-xl border border-red-300 px-4 py-2" onClick={() => setDraftCancel(true)}>安全取消原草稿儲存</button></>}
      </div>
      {draftCancel && !draftDecision && !draftCleanup && <div className="mt-3 rounded-xl border border-red-200 bg-white p-3"><p>只取消尚未完成的原儲存；若已完成就查回原結果，不刪照片、不撤銷已保存草稿。確定取消？</p><button disabled={busy} className="mt-3 min-h-11 rounded-xl border px-4 py-2" onClick={() => void reconcileSellerDraft('abandon')}>確認安全取消草稿儲存</button><button disabled={busy} className="ml-3 min-h-11 rounded-xl border px-4 py-2" onClick={() => setDraftCancel(false)}>返回草稿查核</button></div>}
    </div>}
    {removalPending && <section aria-label="私人照片移除恢復" role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm space-y-3">
      <p className="font-semibold">{removalDecision?'原照片移除未套用，請核對目前狀態':removalCleanup?'照片移除已查核，本機紀錄待清理':'原私人照片移除結果待確認'}</p>
      <p>重開只讀原回執，不會自動重送。已確認的移除不會撤回；檔案清理狀態與使用清單移除分開顯示。</p>
      {removalDecision&&<div className="rounded-xl bg-white p-3 space-y-1"><p>目前草稿版本：{removalConfirmed.current?.media?.sellerDraftVersion??'照片已不在可讀取範圍'}</p><p>目前名稱：{removalConfirmed.current?.media?.sellerDraft?.form.title||'未填寫或不再可用'}</p><p className="whitespace-pre-wrap">目前說明：{removalConfirmed.current?.media?.sellerDraft?.form.description||'未填寫或不再可用'}</p><p>目前售價：{removalConfirmed.current?.media?.sellerDraft?.form.price||'未填寫'}</p><p>目前狀態：{removalConfirmed.current?.media?.listingId||removalConfirmed.current?.media?.wishItemId?'已用於其他內容':removalConfirmed.current?.media?'原移除未通過版本或用途檢查':'無法再讀取原照片'}。本頁未保存文字仍保留。</p></div>}
      <div className="flex flex-wrap gap-3">
        {removalCleanup?<button className="min-h-11 rounded-xl border bg-white px-4 py-2" disabled={busy} onClick={()=>void reconcileRemoval('cleanup')}>重試移除紀錄清理</button>:removalDecision?<><button className="min-h-11 rounded-xl border bg-white px-4 py-2" disabled={busy} onClick={()=>void reconcileRemoval('read')}>重新查核原移除</button><button className="min-h-11 rounded-xl border bg-white px-4 py-2" disabled={busy} onClick={()=>void reconcileRemoval('close')}>已核對目前狀態，保留文字並關閉原移除</button></>:<><button className="min-h-11 rounded-xl border bg-white px-4 py-2" disabled={busy} onClick={()=>void reconcileRemoval('read')}>查核原照片移除</button><button className="min-h-11 rounded-xl border bg-white px-4 py-2" disabled={busy} onClick={()=>void reconcileRemoval('retry')}>重試同一照片移除</button><button className="min-h-11 rounded-xl border bg-white px-4 py-2" disabled={busy} onClick={()=>setRemovalCancel(true)}>安全停止原移除</button></>}
      </div>
      {removalCancel&&!removalDecision&&!removalCleanup&&<div className="rounded-xl border bg-white p-3"><p>只停止尚未完成的原移除；如果已移除會回報原結果，不會復原照片。確定停止？</p><button className="mt-3 min-h-11 rounded-xl border px-4 py-2" disabled={busy} onClick={()=>void reconcileRemoval('abandon')}>確認安全停止移除</button><button className="ml-3 min-h-11 rounded-xl border px-4 py-2" disabled={busy} onClick={()=>setRemovalCancel(false)}>保留原移除</button></div>}
    </section>}
    {message && <div role="status" className="rounded-2xl bg-blue-50 p-4 text-sm text-blue-900">{message}</div>}
    {ready&&<div className="rounded-2xl border bg-white p-4 text-sm" aria-label="本機刊登草稿保存">
      <p role="status">{localFailed?'本機草稿保存失敗或已由另一分頁更新；本頁文字仍保留供複製，已暫停送出。':localDrafts.writing?'正在保存本機文字與共同設定，離頁前請等候完成…':'本機文字與共同設定已保存於此瀏覽器；私人草稿是否已送到後台，請看各件的儲存狀態。'}</p>
      <p className="mt-1 text-xs text-stone-500">重開會恢復未送出的文字及約略地點；公開同意與逐件確認必須重新勾選。其他裝置不會讀到本機草稿。</p>
      {localFailed&&<button className="mt-3 min-h-11 rounded-xl border px-4 py-2" disabled={busy} onClick={()=>void rereadLocalDrafts()}>重新讀取本機草稿</button>}
    </div>}
    {!ready && !message && <p className="text-sm text-stone-500">正在恢復私人草稿…</p>}

    {cards.some(card => !card.published) && <section className="rounded-3xl bg-white p-6 shadow-sm sm:p-8" aria-label="共同刊登設定">
      <h2 className="text-xl font-semibold">共同刊登設定</h2>
      <p className="mt-2 text-sm text-stone-500">同一批商品使用以下地點、交付方式與失效日期。可先編輯私人草稿；公開前請逐件核對。修改共同設定後須重新確認各件商品。</p>
      <fieldset disabled={locked || localFailed}>
      <div className="mt-5"><ListingLocationPicker value={details} token={token} disabled={locked || localFailed} fieldProps={sharedProps} onChange={location => updateDetails(location)} /></div>
      <div className="mt-5 flex flex-wrap gap-5 text-sm">
        <label><input {...sharedProps('delivery')} type="checkbox" checked={details.meetup} onChange={event => updateDetails({ meetup: event.target.checked })} /> 面交</label>
        <label><input type="checkbox" checked={details.shipping} onChange={event => updateDetails({ shipping: event.target.checked })} /> 寄送</label>
        <label><input type="checkbox" checked={details.negotiable} onChange={event => updateDetails({ negotiable: event.target.checked })} /> 可議價</label>
      </div>
      <div className="mt-5"><DateField {...sharedProps('expiryDate')} label="自訂失效日期（不填預設 30 天）" disabled={locked || localFailed} value={details.expiryDate} onChange={expiryDate => updateDetails({ expiryDate })} /></div>
      <label className="mt-5 flex min-h-11 items-start gap-3 text-sm"><input {...sharedProps('consent')} type="checkbox" checked={details.consent} onChange={event => updateDetails({ consent: event.target.checked })} />在地圖顯示商品的大約位置（約 2 公里範圍），到這次刊登結束為止（選填）</label>
      <p className="mt-1 text-xs text-stone-500">不勾選也能刊登。隨時可以在「我的商品」停止顯示；不是你的即時定位。</p>
      </fieldset>
    </section>}

    <section className="space-y-5" aria-label="私人商品草稿">
      {ready && !cards.length && <p className="rounded-3xl bg-white p-8 text-center text-stone-500">還沒有私人商品照片，現在就拍第一件吧。</p>}
      {cards.map((card, index) => <article key={card.id} className="rounded-3xl bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-start gap-5">{!card.unavailable && <PrivatePhoto id={card.id} token={token} label={card.published ? '已確認刊登的商品實拍照片' : '僅本人可見的商品照片'} />}
          <div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-widest text-stone-500">第 {index + 1} 件 · {card.published ? '刊登已確認' : '私人草稿'}</p>
            <h3 className="mt-2 text-lg font-semibold">{card.form.title || '等待辨識或手動填寫'}</h3>
            <p className="mt-2 text-sm text-stone-600">{card.published ? '原刊登已確認。最新狀態請前往我的商品查看。' : card.ai === 'PENDING' || card.ai === 'PROCESSING' ? aiQueueText('photo', card.ai, card.queue ?? null) : card.ai === 'COMPLETED' ? 'AI 已提供建議，請核對商品實況' : card.ai === 'FAILED' ? photoAiFailedText(card.aiRetryLimit === true) : aiAvailable === false ? '可手動填寫私人草稿' : '可請 AI 辨識'}</p>
            {card.draft && <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">AI 參考價格：{card.draft.estimatedPriceLowTwd === null ? '無足夠依據' : `NT$${card.draft.estimatedPriceLowTwd}–${card.draft.estimatedPriceHighTwd}`}<br />{card.draft.priceBasis || '請自行核對市場價格'}<p className="mt-1 text-xs">AI 可能辨識錯誤；下方售價由賣家決定。</p></div>}
          </div>
        </div>
        {!card.published && <><div className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="text-sm">商品名稱<input {...fieldProps(card.id, 'title')} className="mt-1 w-full rounded-xl border p-3" disabled={locked} readOnly={card.unavailable || localFailed} maxLength={100} value={card.form.title} onChange={event => updateField(card.id, 'title', event.target.value)} onBlur={event => saveOnBlur(card, event)} /></label>
          <label className="text-sm">品牌（選填）<input {...fieldProps(card.id, 'brand')} className="mt-1 w-full rounded-xl border p-3" disabled={locked} readOnly={card.unavailable || localFailed} maxLength={60} value={card.form.brand} onChange={event => updateField(card.id, 'brand', event.target.value)} onBlur={event => saveOnBlur(card, event)} /></label>
          <label className="text-sm">分類<select {...fieldProps(card.id, 'category')} className="mt-1 w-full rounded-xl border p-3" disabled={locked || card.unavailable || localFailed} value={card.form.category} onChange={event => updateField(card.id, 'category', event.target.value)} onBlur={event => saveOnBlur(card, event)}>{listingCategories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="text-sm">新舊狀態<select {...fieldProps(card.id, 'condition')} className="mt-1 w-full rounded-xl border p-3" disabled={locked || card.unavailable || localFailed} value={conditionChoice(card.form)} onChange={event => chooseCardCondition(card.id, event.target.value)} onBlur={event => saveOnBlur(card, event)}><option value="USED">二手</option><option value="NEW">全新</option><option value="GIFT">{GIFT_CHOICE_LABEL}</option></select></label>
          <div className="text-sm">{giftPrice(card.form.price) ? <><label>賣家售價<input {...fieldProps(card.id, 'price')} className="mt-1 w-full rounded-xl border bg-stone-100 p-3 text-stone-500" readOnly aria-readonly="true" value={GIFT_PRICE_TEXT} /></label><p className="mt-1 text-xs text-stone-500">選了贈物就是免費送；要收錢請把新舊狀態改回二手或全新。</p></> : <label>賣家售價（TWD）<input {...fieldProps(card.id, 'price')} className="mt-1 w-full rounded-xl border p-3" disabled={locked} readOnly={card.unavailable || localFailed} inputMode="decimal" maxLength={128} value={card.form.price} onChange={event => updateField(card.id, 'price', event.target.value)} onBlur={event => saveOnBlur(card, event)} placeholder="請填寫或確認售價" /></label>}
            {card.draft && !card.touched.price && card.draft.estimatedPriceLowTwd !== null && <p className="mt-1 text-xs text-amber-800">此售價由 AI 參考區間中間值預填，不是已驗證行情；發布前請確認或修改。</p>}
          </div>
          <label className="text-sm sm:col-span-2">商品說明<textarea {...fieldProps(card.id, 'description')} className="mt-1 min-h-32 w-full rounded-xl border p-3" disabled={locked} readOnly={card.unavailable || localFailed} maxLength={3000} value={card.form.description} onChange={event => updateField(card.id, 'description', event.target.value)} onBlur={event => saveOnBlur(card, event)} /></label>
        </div>
          {localDrafts.get(card.id)?.conflict&&<section aria-label={`第 ${index+1} 件本機草稿與後台比較`} className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
            {localDrafts.get(card.id)?.latest?<><p className="font-semibold">後台版本已變更：本機基準 {localDrafts.get(card.id)!.value.baseVersion}，目前 {localDrafts.get(card.id)!.latest!.version}。本機修改仍在上方，請核對後選擇。</p>
              <p className="mt-2 whitespace-pre-wrap">後台目前名稱：{localDrafts.get(card.id)!.latest!.draft.form.title||'未填寫'}</p>
              <p className="whitespace-pre-wrap">後台目前說明：{localDrafts.get(card.id)!.latest!.draft.form.description||'未填寫'}</p>
              <p>後台目前品牌：{localDrafts.get(card.id)!.latest!.draft.form.brand||'未填寫'}</p>
              <p>後台目前分類：{listingCategories.find(([key])=>key===localDrafts.get(card.id)!.latest!.draft.form.category)?.[1]}</p>
              <p>後台目前新舊：{localDrafts.get(card.id)!.latest!.draft.form.condition==='NEW'?'全新':'二手'}</p>
              <p>後台目前售價：{localDrafts.get(card.id)!.latest!.draft.form.price||'未填寫'}</p>
              <div className="mt-3 flex flex-wrap gap-3"><button className="min-h-11 rounded-xl border bg-white px-4 py-2" disabled={actionsLocked} onClick={()=>void chooseLocalDraft(card.id,'keep')}>保留本機文字，採用目前版本</button><button className="min-h-11 rounded-xl border bg-white px-4 py-2" disabled={actionsLocked} onClick={()=>void chooseLocalDraft(card.id,'server')}>採用後台目前草稿</button><button className="min-h-11 rounded-xl border bg-white px-4 py-2" disabled={busy} onClick={()=>void reload().catch(()=>setMessage('後台草稿讀取失敗；本機文字仍保留，沒有送出。'))}>重新讀取後台草稿</button></div></>
              :<><p>此照片已不在可編輯的私人清單；本機文字備份仍保留供複製，請到我的商品核對。此頁不會重建照片或商品。</p><button className="mt-3 min-h-11 rounded-xl border bg-white px-4 py-2" disabled={actionsLocked} onClick={()=>void discardLocalText(card.id)}>捨棄這份本機文字草稿</button></>}
          </section>}
          {!!card.draft?.uncertainties.length && <section aria-label={`第 ${index+1} 件刊登前提醒`} className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-semibold">刊登前想一下：這幾件事照片看不出來</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">{card.draft.uncertainties.map((item, i) => <li key={i} className="break-words">{item}</li>)}</ul>
            <p className="mt-2">知道答案就補進「商品說明」，買家比較敢買；不補也可以刊登。這份提醒只有你看得到，不會公開。</p></section>}
          {card.draft && <details className="mt-4 text-sm text-stone-600"><summary className="cursor-pointer">查看 AI 辨識依據</summary><ul className="mt-2 list-disc pl-5">{card.draft.evidence.map((item, i) => <li key={`e${i}`}>{item}</li>)}</ul></details>}
          {card.ai === 'COMPLETED' && !card.unavailable && <MarketingAssistantWeb token={token} userId={userId} sourceMediaId={card.id} getExpectedVersion={()=>cardsRef.current.find(item=>item.id===card.id)?.version??-1}
            beforeStart={async () => !busyRef.current && !actionsLocked && !draftOperation.current && !savingIds.current.size && !localDrafts.get(card.id)?.conflict && await localDrafts.flush(card.id) && card.form.title.trim().length >= 3 && card.form.description.trim().length >= 10 &&
              !!card.form.price.trim() && !card.saving && !card.publishing && (card.dirty ? await save(card) : true)}
            beforeApprove={async () => {
              const current = cardsRef.current.find(item => item.id === card.id);
              if (busyRef.current || pendingRef.current || draftOperation.current || savingIds.current.size || !ready ||
                !current || localDrafts.get(card.id)?.conflict || !await localDrafts.flush(card.id) || current.dirty || current.saving || current.publishing || current.published) return null;
              const epoch = lifetime.current;
              busyRef.current = true; setBusy(true);
              return () => { if (epoch === lifetime.current) { busyRef.current = false; setBusy(false); } };
            }}
            onApproved={async () => {
              const epoch = lifetime.current;
              const rows = await loadPrivateMediaPages(cursor => api<unknown>(token,
                '/listing-media/unused?purpose=BATCH_ITEM' + (cursor ? `&cursor=${cursor}` : '')));
              if (epoch !== lifetime.current) return;
              const updated = rows.find(row => typeof row === 'object' && row !== null &&
                (row as { id?: unknown }).id === card.id);
              if (!updated) throw new Error('PRIVATE_DRAFT_NOT_FOUND');
              const current = cardsRef.current.find(item => item.id === card.id);
              if (!current || current.dirty || draftOperation.current || savingIds.current.size) throw new Error('PRIVATE_DRAFT_EDIT_PENDING');
              const restored = fromMedia(updated);
              await localDrafts.acknowledge(card.id,restored.version,restored.serverDraft,'server');
              if(epoch!==lifetime.current)return;
              replace(card.id, current => current.dirty ? current : restored);
            }} pageLocked={actionsLocked} aiNotice={aiStatus.marketing}/>}
          <label data-batch-review className="mt-5 flex min-h-11 items-start gap-3 rounded-xl border border-stone-300 bg-stone-50 p-3 text-sm"><input {...fieldProps(card.id, 'review')} type="checkbox" checked={card.confirmed} disabled={actionsLocked || !!localDrafts.get(card.id)?.conflict || card.unavailable || card.saving} onChange={() => confirmCard(card)} />我已逐欄確認第 {index + 1} 件商品的照片、內容及售價</label>
          {card.error && <p id={`listing-error-${card.id}`} role="alert" className="mt-4 text-sm text-red-700">{card.error}</p>}
          <div className="mt-6 flex flex-wrap gap-3">
            {aiAvailable !== false && !card.aiRetryLimit && (card.ai === 'SKIPPED' || card.ai === 'FAILED') && <button className="inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2 text-sm" disabled={actionsLocked || !!localDrafts.get(card.id)?.conflict || card.unavailable} onClick={() => void requestAi(card.id)}><RefreshCw size={16} />{card.ai === 'FAILED' ? '重新辨識' : 'AI 辨識'}</button>}
            {card.dirty || card.saving ? <button className="inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2 text-sm" disabled={actionsLocked || !!localDrafts.get(card.id)?.conflict || card.unavailable || card.saving} onClick={() => void save(card)}>{card.saving ? '儲存中…' : '儲存私人草稿'}</button>
              : <span role="status" className="inline-flex min-h-11 items-center px-1 text-sm text-stone-500">私人草稿已儲存</span>}
            <button className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-stone-900 px-5 py-2 text-sm font-semibold text-white" disabled={actionsLocked || !!localDrafts.get(card.id)?.conflict || card.unavailable || card.saving || card.publishing} onClick={() => void publishReviewed([card])}><Sparkles size={16} />{card.publishing ? '刊登中…' : '確認並刊登'}</button>
            <button aria-label={`刪除第 ${index + 1} 件私人照片`} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-red-200 px-4 py-2 text-sm text-red-700" disabled={actionsLocked || !!localDrafts.get(card.id)?.conflict || card.unavailable} onClick={() => void remove(card.id)}><Trash2 size={16} />刪除</button>
          </div>
        </>}
      </article>)}
    </section>
    {cards.some(card => !card.published) && <div className="rounded-2xl border border-stone-200 bg-white p-5"><p className="mb-3 text-sm text-stone-600">僅送出已逐件核對的商品；任何一件失敗或結果待確認時，後續商品會停止送出。</p><button className="min-h-11 rounded-xl bg-stone-900 px-5 py-3 text-sm font-semibold text-white" disabled={actionsLocked || !confirmedCards.length || confirmedCards.some(card => card.saving)} onClick={() => void publishReviewed(confirmedCards)}>刊登已逐件確認的商品（{confirmedCards.length}）</button></div>}
    <Link to="/my-listings" className="inline-flex min-h-11 items-center rounded-xl border bg-white px-5 py-3 text-sm text-blue-700">前往我的商品查看與管理</Link>
  </div>;
}
