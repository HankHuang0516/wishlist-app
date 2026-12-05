import { ListingLocationPicker } from './ListingLocationPicker';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, ImageRef, SaveFormat } from 'expo-image-manipulator';
import { File, Paths } from 'expo-file-system';
import { ApiError, createApi } from './api';
import { jpegPhotoUploadForm } from './photoUploadForm';
import { uploadPhotoRecord } from './photoUploadRecovery';
import { buildListingBody, CATEGORIES, emptyListingForm, ListingForm, ListingFormError, parsePhotoRecord, PhotoRecord, uuid } from './listingForm';
import { ListingExpiryPicker } from './ListingExpiryPicker';
import { chooseCondition, conditionChoice, giftPrice, GIFT_CHOICE_LABEL, GIFT_PRICE_TEXT, type ConditionChoice } from '../shared/listingGiftChoice';
import { PendingStoreError } from './pendingStore';
import { pendingRequestKey, privatePendingStore } from './nativePendingStore';
import { iosColors, iosRadius, iosShadow, iosSpacing, iosType, minimumTapSize } from './iosTheme';

type Photo = { key: string; uri: string; record?: PhotoRecord; failed?: boolean };
export function ListingComposer({ api, apiUrl, userId, onClose, onSaved }: { api: ReturnType<typeof createApi>; apiUrl: string; userId: number; onClose: () => void; onSaved: (status: string) => void }) {
  const [mapTouch, setMapTouch] = useState(false);   // a finger on the place map stops this screen scrolling (Android)
  const [step,setStep]=useState(0);
  const { width, fontScale } = useWindowDimensions();
  const compactSteps = width < 360 || fontScale >= 1.3;
  const [form, setForm] = useState<ListingForm>({ ...emptyListingForm });
  const [clientId] = useState(() => Crypto.randomUUID());
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [picker, setPicker] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const requestKey = useRef<string | null>(null);
  const active = useRef(true);
  const busyRef = useRef(false);
  const begin = () => { if (busyRef.current) return false; busyRef.current = true; setBusy(true); setError(''); return true; };
  const end = () => { busyRef.current = false; setBusy(false); };
  const locked = busy || pending !== null || !ready;
  const change = <K extends keyof ListingForm>(key: K, value: ListingForm[K]) => setForm(old => ({ ...old, [key]: value }));
  // 新舊狀態的「贈物」選項（Hank 2026-12-05）：選了售價變 0，可議價對贈物沒有意義，一起關掉。
  const choose = (value: ConditionChoice) => setForm(old => ({ ...chooseCondition(old, value), ...(value === 'GIFT' ? { negotiable: false } : {}) }));
  const gift = giftPrice(form.price);

  async function restore() {
    setError(''); setReady(false);
    try {
      const key = await pendingRequestKey(apiUrl, userId, 'listing');
      const saved = await privatePendingStore.get(key);
      if (saved) {
        const body = JSON.parse(saved);
        if (!uuid(body?.clientListingId) || typeof body.publish !== 'boolean' || !Array.isArray(body.mediaIds) || body.mediaIds.some((id: unknown) => !uuid(id))) throw new PendingStoreError();
      }
      if (active.current) { requestKey.current = key; setPending(saved); setReady(true); }
    } catch { if (active.current) setError('無法恢復待確認刊登。請重試恢復；為避免重複商品，尚未允許建立新刊登。'); }
  }
  useEffect(() => { active.current = true; void restore(); return () => { active.current = false; }; }, []);
  function releasePreparedPhoto(photo: Photo) {
    // Only the exact newly encoded JPEG returned by our manipulator is owned
    // here. Never delete picked originals, a cache directory, or remote media.
    const cache = Paths.cache.uri.replace(/\/$/, '') + '/';
    if (photo.uri.startsWith(cache) && !photo.uri.includes('/../')) {
      try { const file = new File(photo.uri); if (file.exists) file.delete(); } catch { /* OS may already have purged this owned cache file. */ }
    }
  }

  async function upload(photo: Photo) {
    const body = jpegPhotoUploadForm(photo.key, photo.uri, 'listing-photo.jpg', 'MANUAL_PHOTO');
    const record = await uploadPhotoRecord(api, apiUrl, photo.key, body, __DEV__);
    setPhotos(old => old.map(p => p.key === photo.key ? { ...p, record, failed: false } : p));
  }
  async function choosePhoto(camera: boolean) {
    if (locked || photos.length >= 8) return;
    if (!begin()) return;
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new ListingFormError('未授予相機權限；也可以從相簿選擇照片。');
      const result = camera ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false }) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 8 - photos.length, quality: 1, exif: false });
      if (result.canceled) return;
      if (result.assets.length > 8 - photos.length) Alert.alert('最多8張照片', '超過上限的照片不會加入。');
      for (const asset of result.assets.slice(0, 8 - photos.length)) {
        const context = ImageManipulator.manipulate(asset.uri); let rendered: ImageRef | undefined;
        let prepared: Photo;
        try {
          if (Math.max(asset.width, asset.height) > 1600) context.resize(asset.width >= asset.height ? { width: 1600 } : { height: 1600 });
          rendered = await context.renderAsync(); const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: false });
          prepared = { key: Crypto.randomUUID(), uri: saved.uri }; setPhotos(old => [...old, prepared]);
        } finally { rendered?.release(); context.release(); }
        try { await upload(prepared); }
        catch { setPhotos(old => old.map(p => p.key === prepared.key ? { ...p, failed: true } : p)); setError('照片尚未上傳成功；請重試或移除，不會將失敗照片假裝成已儲存。'); }
      }
    } catch (failure) { setError(failure instanceof ListingFormError ? failure.message : '無法取得照片，請稍後重試。'); }
    finally { end(); }
  }
  async function retry(photo: Photo) {
    if (locked || !begin()) return;
    try { await upload(photo); } catch { setError('照片上傳失敗，請確認網路後再試。'); } finally { end(); }
  }
  async function removePhoto(photo: Photo) {
    if (locked || !begin()) return;
    try {
      await discardPhoto(photo);
      releasePreparedPhoto(photo);
      setPhotos(old => old.filter(p => p.key !== photo.key));
    } catch { setError('無法確認移除照片，請稍後重試。'); } finally { end(); }
  }
  async function discardPhoto(photo: Photo) {
    let record = photo.record;
    if (!record) {
      try { record = parsePhotoRecord(await api('/listing-media/by-upload-id/' + photo.key), apiUrl, __DEV__); }
      catch (failure) { if (failure instanceof ApiError && failure.status === 404) return; throw failure; }
    }
    await api('/listing-media/' + record.id, { method: 'DELETE' });
  }
  async function save(publish: boolean) {
    if (!ready || !requestKey.current || !begin()) return;
    const recovering = pending !== null;
    let candidate: string | undefined;
    try {
      if (!pending && photos.some(p => !p.record)) throw new ListingFormError('請先重試或移除尚未上傳的照片');
      const body = pending ?? JSON.stringify(buildListingBody({ ...form, negotiable: form.negotiable && !giftPrice(form.price) }, clientId, photos.map(p => p.record!.id), publish));
      candidate = body;
      await privatePendingStore.save(requestKey.current, body);
      setPending(body);
      const result = await api<Record<string, unknown>>('/listings', { method: 'POST', body });
      if (!result || !uuid(result.id) || !['DRAFT', 'PENDING_CONFIRMATION', 'ACTIVE', 'RESERVED', 'SOLD', 'REMOVED', 'EXPIRED'].includes(result.status as string)) throw new Error('Invalid publication response');
      // A retry after restart may acknowledge an original listing whose seller
      // subsequently changed its status elsewhere. Do not demand initial status.
      await privatePendingStore.clear(requestKey.current, body);
      photos.forEach(releasePreparedPhoto);
      onSaved(result.status as string);
    } catch (failure) {
      if (failure instanceof ListingFormError) { setPending(null); setError(failure.message); }
      else if (failure instanceof ApiError && [401, 403].includes(failure.status)) {
        // A login failure now does not prove an earlier timed-out request was
        // never committed. Preserve its journal through logout/re-login.
        setError(failure.status === 401 ? '登入已失效。請選「稍後確認」，重新登入同一帳號後回來重試。原刊登資料仍安全保留。' : '請完成Email驗證並確認照片授權後重試；原刊登識別碼與資料仍保留。');
      }
      else if (failure instanceof ApiError && [400, 422].includes(failure.status)) {
        if (!recovering) {
          try { await privatePendingStore.clear(requestKey.current, candidate); setPending(null); }
          catch { setReady(false); }
        }
        setError(recovering ? '此次重試未被接受，但不能因此判定上次刊登不存在。請稍後確認或重新登入；不會丟棄識別碼建立重複商品。' : '商品資料未被接受，請檢查商品說明、照片與失效日期。');
      }
      else if (failure instanceof PendingStoreError) { setReady(false); setError('裝置尚未安全保存或恢復待確認刊登。請重試恢復，避免重複商品。'); }
      else setError('尚未確認刊登結果。重試會使用相同識別碼與資料，避免重複刊登。');
    } finally { end(); }
  }
  async function close() {
    if (busyRef.current) return;
    if (pending || !ready) { photos.forEach(releasePreparedPhoto); onClose(); return; }
    if (!begin()) return;
    const cleanup = await Promise.allSettled(photos.map(discardPhoto));
    if (cleanup.some(result => result.status === 'rejected')) Alert.alert('照片移除尚未確認', '未能確認所有未使用照片已刪除，但這些照片不會公開。');
    photos.forEach(releasePreparedPhoto);
    onClose();
  }
  const input = (key: 'title' | 'description' | 'brand' | 'price' | 'county' | 'district' | 'latitude' | 'longitude', label: string, numeric = false, multiline = false) => <View key={key} style={s.fieldGroup}><Text style={s.fieldLabel}>{label}</Text><TextInput placeholderTextColor={iosColors.secondaryLabel} accessibilityLabel={label} placeholder={numeric ? '請輸入數字' : '請輸入'} value={form[key]} onChangeText={value => change(key, value)} editable={!locked} keyboardType={numeric ? 'decimal-pad' : 'default'} multiline={multiline} style={[s.input, multiline && s.multiline]} /></View>;
  const toggle = (key: 'meetup' | 'shipping' | 'negotiable' | 'consent', label: string) => <Pressable key={key} accessibilityRole="checkbox" accessibilityState={{ checked: form[key], disabled: locked }} disabled={locked} onPress={() => change(key, !form[key])} style={s.option}><Text style={s.text}>{form[key] ? '☑' : '☐'} {label}</Text></Pressable>;
  // Android back goes back one step (上一步) before it leaves the composer (返回是回到上一步).
  return <Modal visible animationType="slide" onRequestClose={() => { if (step > 0 && !pending && !busyRef.current) { setStep(n => n - 1); return; } void close(); }}><SafeAreaView style={s.screen}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={s.header}><Text style={s.title}>刊登好物</Text><Pressable accessibilityRole="button" disabled={busy} onPress={() => void close()} style={s.option}><Text style={s.text}>{pending || !ready ? '稍後確認' : '取消'}</Text></Pressable></View>
    <View style={s.progress}>{['商品資料','交易與地點','確認刊登'].map((label,index)=><Pressable key={label} accessibilityLabel={`${index+1} ${label}`} accessibilityRole="tab" accessibilityState={{selected:step===index,disabled:locked}} disabled={locked} style={[s.chip,s.progressStep,step===index&&s.selected]} onPress={()=>setStep(index)}><Text style={s.stepText}>{index+1} {compactSteps ? ['商品','地點','確認'][index] : label}</Text></Pressable>)}</View>
    <ScrollView scrollEnabled={!mapTouch} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
      <Text style={s.text}>個人二手與新品。不處理付款，請以站內聯絡預約面交。</Text>
      {pending && <Text style={s.text}>已恢復上次待確認刊登。重試使用原識別碼與完整資料；也可稍後返回確認，不會重新建立商品。</Text>}
      {!ready && <Pressable accessibilityRole="button" disabled={busy} style={s.chip} onPress={() => void restore()}><Text style={s.text}>重試恢復待確認刊登</Text></Pressable>}
      {step===0&&<>{input('title', '商品名稱')}{input('description', '商品狀況與說明', false, true)}{input('brand', '品牌（可留空）')}{gift ? <View style={s.fieldGroup}><Text style={s.fieldLabel}>售價</Text><View accessible accessibilityLabel={`售價：${GIFT_PRICE_TEXT}`} style={[s.input, s.giftPrice]}><Text style={s.small}>{GIFT_PRICE_TEXT}</Text></View><Text style={s.small}>選了贈物就是免費送；要收錢請改回二手或新品。</Text></View> : input('price', '售價 TWD（0為贈送）', true)}
      <View style={s.wrap}>{(['USED', 'NEW', 'GIFT'] as const).map(value => <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: conditionChoice(form) === value }} disabled={locked} style={[s.chip, conditionChoice(form) === value && s.selected]} onPress={() => choose(value)}><Text style={s.text}>{value === 'USED' ? '二手' : value === 'NEW' ? '新品' : GIFT_CHOICE_LABEL}</Text></Pressable>)}</View>
      <View style={s.wrap}>{CATEGORIES.map(([value, label]) => <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: form.category === value }} disabled={locked} style={[s.chip, form.category === value && s.selected]} onPress={() => change('category', value)}><Text style={s.text}>{label}</Text></Pressable>)}</View>
      <Text style={s.section}>實拍照片 {photos.length}/8</Text>
      <View style={s.wrap}>{photos.map(photo => <View key={photo.key} style={s.photo}><Image source={{ uri: photo.uri }} style={s.preview} accessibilityLabel="選取的商品照片" /><Text style={s.small}>{photo.record ? '已上傳' : '尚未上傳'}</Text>{photo.failed && <Pressable accessibilityRole="button" disabled={locked} style={s.option} onPress={() => void retry(photo)}><Text style={s.text}>重試</Text></Pressable>}<Pressable accessibilityRole="button" disabled={locked} style={s.option} onPress={() => void removePhoto(photo)}><Text style={s.text}>移除</Text></Pressable></View>)}</View>
      <View style={s.wrap}><Pressable accessibilityRole="button" disabled={locked || photos.length >= 8} style={s.chip} onPress={() => void choosePhoto(false)}><Text style={s.text}>從相簿選擇</Text></Pressable><Pressable accessibilityRole="button" disabled={locked || photos.length >= 8} style={s.chip} onPress={() => void choosePhoto(true)}><Text style={s.text}>拍攝照片</Text></Pressable></View>
      </>}{step===1&&<><Text style={s.section}>商品所在行政區</Text><ListingLocationPicker api={api} value={form} disabled={locked} onMapTouch={setMapTouch} onChange={value=>setForm(old=>({...old,...value,consent:false}))}/>
      {toggle('meetup', '可面交')}{toggle('shipping', '可寄送')}{!gift && toggle('negotiable', '可議價')}
      <Text style={s.section}>失效日期（選填）</Text><Text style={s.text}>{form.expiryDate || '預設：發布後 30 天'}</Text>
      <Pressable accessibilityRole="button" disabled={locked} style={s.chip} onPress={() => setPicker(true)}><Text style={s.text}>自訂失效日期 · 選用</Text></Pressable>
      {!!form.expiryDate && <Pressable accessibilityRole="button" disabled={locked} style={s.option} onPress={() => change('expiryDate', '')}><Text style={s.text}>清除，使用預設30天</Text></Pressable>}
      {picker && !locked && <ListingExpiryPicker value={form.expiryDate} onApply={date => { change('expiryDate', date); setPicker(false); }} onCancel={() => setPicker(false)} />}
      {toggle('consent', '在地圖顯示商品的大約位置（約 2 公里範圍），到這次刊登結束為止（選填）')}
      <Text style={s.small}>不勾選也能刊登，商品會保留在我的商品與分享連結。隨時可以在「我的商品」停止顯示；不是你的即時定位。</Text>
      </>}{step===2&&<View style={{padding:16,gap:12,borderRadius:16,backgroundColor:iosColors.surface}}><Text style={s.section}>確認商品與交易方式</Text><Text style={s.title}>{form.title||'商品名稱未填'}</Text><Text style={s.text}>{gift?GIFT_PRICE_TEXT:form.price?'NT$'+form.price:'售價未填'} · {form.condition==='USED'?'二手':'全新'}</Text><Text style={s.text}>實拍照片 {photos.length}/8</Text><Text style={s.text}>{form.county&&form.district?form.county+' '+form.district:'地點尚未設定'} · {form.latitude&&form.longitude?'已選約略位置':'尚未選位'}</Text><Text style={s.text}>{form.meetup?'可面交 ':''}{form.shipping?'可寄送':''}</Text><Text style={s.small}>{form.consent?'會在地圖顯示大約位置，到這次刊登結束為止。':'這次不在地圖顯示；仍可刊登及分享。'}</Text><Text style={s.small}>確認內容後才會發布。草稿不會公開；目前不提供商品付款服務。</Text></View>}
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}{busy && <ActivityIndicator accessibilityLabel="處理照片或刊登中" />}
    </ScrollView><View style={{padding:12,gap:8,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:iosColors.separator,backgroundColor:iosColors.surface}}>{!pending&&<View style={s.wrap}>{step>0&&<Pressable accessibilityRole="button" disabled={busy} style={s.chip} onPress={()=>setStep(n=>n-1)}><Text style={s.text}>上一步</Text></Pressable>}{step<2&&<Pressable accessibilityRole="button" disabled={locked} style={s.button} onPress={()=>setStep(n=>n+1)}><Text style={s.white}>下一步：{step===0?'交易與地點':'確認刊登'}</Text></Pressable>}</View>}{pending||step===2?<>
      {pending ? <Pressable accessibilityRole="button" disabled={busy || !ready} style={s.button} onPress={() => void save(true)}><Text style={s.white}>重試相同刊登</Text></Pressable> : <><Pressable accessibilityRole="button" disabled={busy || !ready} style={s.button} onPress={() => void save(true)}><Text style={s.white}>發布商品</Text></Pressable><Pressable accessibilityRole="button" disabled={busy || !ready} style={s.option} onPress={() => void save(false)}><Text style={s.text}>儲存草稿</Text></Pressable></>}
</>:<Pressable accessibilityRole="button" disabled={locked} style={s.option} onPress={()=>void save(false)}><Text style={s.text}>先儲存草稿（不公開）</Text></Pressable>}</View>
  </KeyboardAvoidingView></SafeAreaView></Modal>;
}
const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: iosColors.background }, flex: { flex: 1 }, header: { minHeight: 56, paddingHorizontal: iosSpacing.md, paddingVertical: iosSpacing.xs, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: iosColors.separator }, content: { padding: iosSpacing.lg, gap: iosSpacing.md, paddingBottom: 48 },
  title: { ...iosType.title, color: iosColors.label }, text: { ...iosType.body, color: iosColors.label }, small: { ...iosType.subheadline, color: iosColors.secondaryLabel }, section: { ...iosType.headline, color: iosColors.label, marginTop: iosSpacing.sm }, fieldGroup: { gap: iosSpacing.xs }, fieldLabel: { ...iosType.subheadline, color: iosColors.label, fontWeight: '600' }, input: { minHeight: 52, borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, padding: iosSpacing.md, borderRadius: iosRadius.control, fontSize: 17, color: iosColors.label, backgroundColor: iosColors.surface, ...iosShadow }, multiline: { minHeight: 116, textAlignVertical: 'top' },
  progress: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  giftPrice: { justifyContent: 'center', backgroundColor: iosColors.background },
  progressStep: { flex: 1, minWidth: 0, paddingHorizontal: 6, alignItems: 'center' },
  stepText: { ...iosType.footnote, color: iosColors.label, textAlign: 'center', fontWeight: '600' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: iosSpacing.xs }, chip: { minHeight: minimumTapSize, paddingHorizontal: iosSpacing.md, paddingVertical: iosSpacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, backgroundColor: iosColors.surface, borderRadius: iosRadius.pill, justifyContent: 'center' }, selected: { backgroundColor: iosColors.tintSoft, borderColor: iosColors.tint }, option: { minHeight: minimumTapSize, padding: iosSpacing.sm, justifyContent: 'center', alignItems: 'center' }, button: { minHeight: 52, padding: iosSpacing.md, borderRadius: iosRadius.control, backgroundColor: iosColors.tint, alignItems: 'center', justifyContent: 'center' }, white: { color: iosColors.white, ...iosType.headline }, error: { color: iosColors.danger, ...iosType.subheadline, backgroundColor: iosColors.dangerSoft, borderRadius: iosRadius.control, padding: iosSpacing.sm }, photo: { width: 124, gap: iosSpacing.xs }, preview: { width: 124, height: 104, borderRadius: iosRadius.control, backgroundColor: iosColors.surfaceSecondary },
});
