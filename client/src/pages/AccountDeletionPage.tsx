import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { API_URL } from '../config';
import { erasePrivatePendingData } from '../lib/webPendingStore';
import { getDisplayLocale } from '../utils/localization';
import { deletionText as dt } from '../lib/accountDeletionCopy';
import { recoverDeletionJournal,publishDeletionJournal,verifyDeletionJournal,clearDeletionJournal } from '../lib/deletionRecoveryWeb';
import { ADDITIONAL_DELETION_LABELS, DELETION_IMPACT_LABELS, useDeletionImpact } from '../lib/deletionImpactWeb';
import {
  abandonDeletion, createPendingDeletion, lookupDeletion,
  submitDeletion, type DeletionResult, type PendingDeletion,
} from '../lib/accountDeletionWeb';

export default function AccountDeletionPage() {
  const { user,token }=useAuth();
  return <DeletionSession key={`${user?.id??'anonymous'}:${token??''}`}/>;
}

function DeletionSession() {
  const { token, user, logout } = useAuth();
  const [confirmationPhrase]=useState(()=>getDisplayLocale().startsWith('zh')?'刪除帳號':'DELETE ACCOUNT');
  const generation=useRef(0);
  const [initial,setInitial]=useState<{pending:PendingDeletion|null;invalid:boolean;ready:boolean}>({pending:null,invalid:false,ready:false});
  const [pending, setPending] = useState<PendingDeletion | null>(null);
  const [storagePaused,setStoragePaused]=useState(false),[readAttempt,setReadAttempt]=useState(0);
  const [result, setResult] = useState<DeletionResult | null>(null);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const [cleanup, setCleanup] = useState<'idle' | 'pending' | 'done' | 'failed'>('idle');
  const [cleanupAttempt, setCleanupAttempt] = useState(0);
  const operationBusy = useRef(false);
  const foreignPending = !!pending && !!user && user.id !== pending.userId;
  const impactRead = useDeletionImpact(token, user?.id, initial.ready && !initial.pending && !initial.invalid && !pending && !storagePaused);
  const { impact } = impactRead;
  useLayoutEffect(()=>{generation.current++;operationBusy.current=true;return()=>{generation.current++;operationBusy.current=true;};},[]);

  useEffect(() => {
    if (result?.kind !== 'confirmed' || result.ack.state !== 'ERASED' || !pending || foreignPending) return;
    let live = true; setCleanup('pending');
    // A server receipt authorizes only the original account's local cleanup.
    // Keep the deletion journal until cleanup succeeds, including after reload.
    void erasePrivatePendingData(new URL(pending.apiUrl, window.location.origin).href, pending.userId)
      .then(() => { if (live) setCleanup('done'); })
      .catch(() => { if (live) setCleanup('failed'); });
    return () => { live = false; };
  }, [result, pending, foreignPending, cleanupAttempt]);

  useEffect(()=>{
    let live=true;operationBusy.current=true;setBusy(true);setStoragePaused(false);setIssue('');setResult(null);setCleanup('idle');
    setInitial({pending:null,invalid:false,ready:false});
    void(async()=>{
      try{
        const restored=await recoverDeletionJournal(API_URL);if(!live)return;
        setInitial({pending:restored.journal,invalid:false,ready:true});setPending(restored.journal);
        if(!restored.journal)return;
        setPassword('');setConfirmation('');
        if(user&&user.id!==restored.journal.userId){setIssue('此瀏覽器保留另一帳號的未確認刪除操作；不會使用目前帳號查詢或建立新刪除，請由原帳號核對。');return;}
        const value=await lookupDeletion(restored.journal);if(!live)return;setResult(value);
        if(value.kind==='unconfirmed')setIssue('原刪除操作的結果仍未確認；不會自動重送刪除。');
      }catch{if(live){setStoragePaused(true);setInitial({pending:null,invalid:true,ready:true});}}
      finally{if(live){operationBusy.current=false;setBusy(false);}}
    })();return()=>{live=false;};
  },[readAttempt,user?.id,token]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operationBusy.current || !initial.ready || initial.invalid || storagePaused || pending || !impact || !impactRead.canSubmit || !token || !user || !password || confirmation !== confirmationPhrase) return;
    if (!window.confirm(dt("永久刪除目前本人帳號？願望、刊登與本人訊息將無法復原；照片清理可能需要後續處理。"))) return;
    operationBusy.current = true;
    const currentGeneration=generation.current;
    setBusy(true); setIssue('');
    let stage:'proof'|'journal'|'submit'='proof';
    try {
      const profile = await fetch(`${API_URL}/users/me`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (!profile.ok || (await profile.json()).id !== user.id) throw new Error('登入帳號已改變；沒有送出刪除。');
      if(generation.current!==currentGeneration)return;
      stage='journal';
      const journal = createPendingDeletion(API_URL, user.id, token);
      // Publish is an immutable encrypted IndexedDB CAS, before dispatch.
      // Never include the password or typed confirmation in recovery data.
      await publishDeletionJournal(journal,()=>generation.current===currentGeneration);
      if(generation.current!==currentGeneration)return;
      setPending(journal);
      const exactPassword = password;
      setPassword(''); setConfirmation('');
      stage='submit';
      await verifyDeletionJournal(journal,()=>generation.current===currentGeneration);
      if(generation.current!==currentGeneration)return;
      const settled = await submitDeletion(journal, exactPassword);
      if(generation.current!==currentGeneration)return;
      setResult(settled);
      if (settled.kind === 'unconfirmed') setIssue('尚未確認刪除結果；原操作已保存。請查詢結果，或讓伺服器確認放棄後再重試。');
    } catch { if(generation.current===currentGeneration){if(stage==='journal')setStoragePaused(true);setIssue(stage==='proof'?'登入帳號已改變；沒有送出刪除。':stage==='journal'?'無法安全保存原刪除操作；沒有送出刪除。請保留本頁並重試。':'尚未確認刪除結果；原操作已保存。請查詢結果，或讓伺服器確認放棄後再重試。');} }
    finally { if(generation.current===currentGeneration){operationBusy.current = false; setBusy(false);} }
  }

  async function check() {
    if (!pending || operationBusy.current || foreignPending) return;
    operationBusy.current = true;
    const currentGeneration=generation.current;
    setBusy(true); setIssue('');
    const settled = await lookupDeletion(pending);
    if(generation.current!==currentGeneration)return;
    setResult(settled);
    if (settled.kind === 'unconfirmed') setIssue('結果仍未確認；不會將登入失效或找不到收據當成成功。');
    operationBusy.current = false;
    setBusy(false);
  }

  async function abandon() {
    if (!pending || operationBusy.current || foreignPending || !window.confirm(dt("只放棄尚未成立的原操作？若帳號已刪除，此動作不會復原帳號。"))) return;
    operationBusy.current = true;
    const currentGeneration=generation.current;
    setBusy(true); setIssue('');
    const settled = await abandonDeletion(pending);
    if(generation.current!==currentGeneration)return;
    setResult(settled);
    if (settled.kind === 'unconfirmed') setIssue('伺服器尚未確認放棄，原操作仍保留；不能安全建立新刪除。');
    operationBusy.current = false;
    setBusy(false);
  }

  async function finish() {
    if (result?.kind !== 'confirmed' || foreignPending || !pending || operationBusy.current) return;
    if (result.ack.state === 'ERASED' && cleanup !== 'done') return;
    const currentGeneration=generation.current;operationBusy.current=true;setBusy(true);
    try{
      await clearDeletionJournal(pending);if(generation.current!==currentGeneration)return;
      if(result.ack.state==='ERASED')logout();else window.location.reload();
    }catch{if(generation.current===currentGeneration)setIssue('刪除結果已確認，但瀏覽器恢復資料尚未清理；請先關閉此分頁。');}
    finally{if(generation.current===currentGeneration){operationBusy.current=false;setBusy(false);}}
  }

  return <div className="mx-auto max-w-2xl space-y-6 rounded-3xl border border-gray-200 bg-white p-6 shadow-sm sm:p-9">
    <header className="space-y-2">
      <p className="text-sm font-semibold text-rose-700">Weesh / Wishlist.ai · {dt('刪除帳號')}</p>
      <h1 className="text-3xl font-semibold tracking-tight">{dt("刪除 Weesh（Wishlist.ai）帳號與相關資料")}</h1>
      <p className="text-sm text-gray-600">{dt("不需要重新安裝 App；可在此網頁登入後提出刪除。此操作只處理目前登入的本人帳號。")}</p>
    </header>
    <div className="space-y-2 rounded-2xl bg-gray-50 p-4 text-sm text-gray-700">
      <p>{dt("刪除後，你的帳號、願望、刊登的商品、你傳的訊息和面交預約會馬上刪掉，不能復原。聊天室會封存，對方自己傳的訊息還會留著。")}</p>
      <p>{dt("商品照片會接著自動刪除，照片多的話要等一會兒。大頭貼和較早上傳的願望照片要由人工刪除，沒有固定時間。")}</p>
      <p>{dt("購買紀錄會留著，但不再連到你的帳號；備份和安全紀錄也會再保留一段時間。")}</p>
      <p>{dt("在 App Store 或 Google Play 買的訂閱不會跟著取消，請到那裡取消。")}</p>
      <p>{dt("更多資訊請閱讀")} <Link to="/privacy" className="underline">{dt("隱私權政策")}</Link>{dt('。')}</p>
    </div>
    {!initial.ready&&<p role="status">{dt('正在安全讀取原刪除操作…')}</p>}
    {initial.invalid && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">{dt("原刪除操作的本機紀錄無法安全讀取。為避免重複送出，這個分頁不會建立新操作；請透過網站意見回饋聯絡支援核對。")}</p>}
    {storagePaused&&<button type="button" disabled={busy} className="min-h-11 rounded-xl border px-4" onClick={()=>setReadAttempt(n=>n+1)}>{dt('重試安全讀取刪除恢復資料')}</button>}
    {!!issue && !initial.invalid && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">{dt(issue as Parameters<typeof dt>[0])}</p>}
    {initial.ready&&!initial.invalid && pending ? <section className="space-y-4">
      <h2 className="text-xl font-semibold">{dt("原刪除操作")}</h2>
      <p className="break-all text-xs text-gray-600">{dt("操作識別碼：")}{pending.clientActionId}</p>
      {result?.kind === 'confirmed' && result.ack.state === 'ERASED' ? <div role="status" className="space-y-2 rounded-xl bg-emerald-50 p-4 text-emerald-900">
        <p className="font-semibold">{dt("伺服器已確認帳號刪除。")}</p>
        <p>{dt("商品照片待清理：")}{result.ack.photoCleanupPending}{dt("；舊資產待核對／清理：")}{result.ack.legacyCleanupPending}{dt("。這不是實體資產或備份全數清除證明。")}</p>
        {cleanup === 'pending' && <p>{dt("正在清理此瀏覽器內本人私密的待確認資料…")}</p>}
        {cleanup === 'done' && <p>{dt("此瀏覽器的本人待確認資料已清理，已防止較晚完成的舊操作重新寫入。")}</p>}
        {cleanup === 'failed' && <div role="alert"><p>{dt("帳號刪除已確認，但此瀏覽器的私密資料尚未完成清理；原回執仍保留，請重試。這不是帳號刪除失敗。")}</p><button type="button" className="min-h-11 rounded-xl border px-4" onClick={() => setCleanupAttempt(value => value + 1)}>{dt("重試本機資料清理")}</button></div>}
      </div> : result?.kind === 'confirmed' ? <p role="status" className="rounded-xl bg-blue-50 p-4">{dt("伺服器已確認放棄原操作；帳號未刪除。")}</p> :
        <p>{dt("尚未取得成功或放棄的伺服器收據。重開瀏覽器只會查詢，不會自動重送刪除。")}</p>}
      {!foreignPending && <div className="flex flex-wrap gap-3">
        {result?.kind !== 'confirmed' && <>
          <button type="button" disabled={busy} onClick={() => void check()} className="rounded-xl border px-4 py-3 disabled:opacity-50">{dt("只查詢原操作結果")}</button>
          <button type="button" disabled={busy} onClick={() => void abandon()} className="rounded-xl border px-4 py-3 disabled:opacity-50">{dt("安全放棄尚未成立的操作")}</button>
        </>}
        {result?.kind === 'confirmed' && <button type="button" disabled={busy||result.ack.state === 'ERASED' && cleanup !== 'done'} onClick={()=>void finish()} className="rounded-xl bg-gray-900 px-4 py-3 text-white disabled:opacity-50">{result.ack.state === 'ERASED' ? dt("完成並登出") : dt("返回刪除表單")}</button>}
      </div>}
    </section> : initial.ready&&!initial.invalid && (!token || !user) ? <section className="space-y-3">
      <p>{dt("請先以原帳號登入，再在此頁確認刪除影響並提出要求。若忘記密碼，可先使用網頁密碼重設；不需透過 App。")}</p>
      <div className="flex flex-wrap gap-3"><Link className="rounded-xl bg-gray-900 px-4 py-3 text-white" to="/login?next=%2Faccount-deletion">{dt("登入後繼續")}</Link><Link className="rounded-xl border px-4 py-3" to="/forgot-password">{dt("重設密碼")}</Link></div>
    </section> : initial.ready&&!initial.invalid && <section className="space-y-4">
      <h2 className="text-xl font-semibold">{dt("本人資料影響盤點")}</h2>
      {impact ? <div className="rounded-xl bg-gray-50 p-4 text-sm">
        <p>{dt("唯讀盤點時間：")}{new Date(impact.capturedAt).toLocaleString(getDisplayLocale().startsWith('zh')?'zh-TW':'en-US')}{dt("；數量可能重疊且會變動，尚未刪除。")}</p>
        <p>{dt("願望清單")} {impact.counts.wishlists}{dt("、願望")} {impact.counts.wishes}{dt("、刊登")} {impact.counts.listings}{dt("、商品照片")} {impact.counts.uploadedPhotos}{dt("、本人訊息")} {impact.counts.messagesAuthored}{dt('。')}</p>
        <details className="mt-3"><summary className="min-h-11 cursor-pointer py-3 font-medium text-blue-800">{getDisplayLocale().startsWith('zh')?'查看完整資料盤點（'+(impact.additionalCounts?32:23)+'項）':'View full inventory ('+(impact.additionalCounts?32:23)+' categories)'}</summary><dl aria-label={dt('完整資料影響盤點')} className="mt-4 grid gap-3 sm:grid-cols-2">
          {Object.entries(DELETION_IMPACT_LABELS).map(([key,label])=><div key={key} className="flex items-start justify-between gap-3 border-t border-gray-200 pt-2"><dt>{dt(label)}</dt><dd className="font-semibold tabular-nums">{impact.counts[key as keyof typeof DELETION_IMPACT_LABELS]}</dd></div>)}
          {impact.additionalCounts&&Object.entries(ADDITIONAL_DELETION_LABELS).map(([key,label])=><div key={key} className="flex items-start justify-between gap-3 border-t border-gray-200 pt-2"><dt>{getDisplayLocale().startsWith('zh')?label:({productInterests:'Like and unlike states',productInterestOperations:'Like operation receipts',notificationPreferences:'Transaction notification preferences',notificationOperations:'Notification preference receipts',pushDevices:'Push device and revocation records',pushEvents:'Queued push events',pushDeliveries:'Push delivery records',sourceInquiries:'Source inquiry records',photoCancellations:'Chat photo abandonment receipts'} as Record<string,string>)[key]}</dt><dd className="font-semibold tabular-nums">{impact.additionalCounts![key as keyof typeof ADDITIONAL_DELETION_LABELS]}</dd></div>)}
        </dl></details>
      </div> : <p>{dt("尚未取得有效盤點，不可送出刪除。")}</p>}
      {impactRead.state==='loading' && <p role="status">{dt('正在重新盤點本人資料…')}</p>}
      {impactRead.state==='failed' && <p role="alert">{dt('無法取得完整刪除影響盤點；沒有送出刪除。請重新盤點後再確認。')}</p>}
      {impact && !impactRead.canSubmit && <p>{dt('目前保留上次盤點；尚未確認最新資料，暫時不能送出刪除。')}</p>}
      <button type="button" disabled={busy || impactRead.state==='loading'} onClick={()=>{if(!operationBusy.current)void impactRead.retry();}} className="min-h-11 rounded-xl border px-4 disabled:opacity-50">{dt('重新盤點')}</button>
      <form onSubmit={(event) => void send(event)} className="space-y-4">
        <label className="block text-sm font-medium">{dt("目前密碼")}<input aria-label={dt("刪除帳號的目前密碼")} type="password" autoComplete="current-password" maxLength={1024} value={password} onChange={event => setPassword(event.target.value)} disabled={busy} readOnly={storagePaused} className="mt-2 block w-full rounded-xl border px-4 py-3" /></label>
        <label className="block text-sm font-medium">{dt('輸入「{phrase}」確認',{phrase:confirmationPhrase})}<input aria-label={dt("輸入刪除帳號以確認")} type="text" maxLength={20} value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={busy} readOnly={storagePaused} className="mt-2 block w-full rounded-xl border px-4 py-3" /></label>
        <button type="submit" disabled={busy || storagePaused || !impactRead.canSubmit || !impact || !password || confirmation !== confirmationPhrase} className="w-full rounded-xl bg-rose-700 px-4 py-3 font-semibold text-white disabled:opacity-50">{dt("永久刪除本人帳號")}</button>
      </form>
    </section>}
  </div>;
}
