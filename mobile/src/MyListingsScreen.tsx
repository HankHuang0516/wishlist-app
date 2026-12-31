import { keepReading, READ_COPY } from './readRetry';
import { useNativeWake } from './steadyRead';
import {ProductInterest} from './ProductInterestView';
import { NativeActionMenu,type NativeMenuAction } from './NativeActionMenu';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError, createApi } from './api';
import { ListingExpiryPicker } from './ListingExpiryPicker';
import { PrivateListingPhoto } from './PrivateListingPhoto';
import { earliestExtensionDate, listingEditBody, managementTab, MANAGEMENT_TABS, ManagedListing, ManagedListingError,
  ManagementTab, mapShown, mapShownUntilEnd, mapStatusText, parseManagedListing, parseManagedListingPage } from './managedListing';
import { ListingLocationPicker } from './ListingLocationPicker';
import type { ListingLocation } from './listingLocation';
import { iosColors, iosRadius, iosShadow, iosSpacing, iosType, minimumTapSize } from './iosTheme';
import { MarketingAssistant } from './MarketingAssistant';
import { listingShareMessage, listingShareUrl } from './listingShare';
import { groupedNumber } from '../shared/taiwanFormat';
import { ConnectionBanner } from './ConnectionBanner';
import { judgeOutcome, outcomeCopy, outcomeUnknown, UNKNOWN_COPY } from './myListingsOutcome';

const NO_PLACE: ListingLocation = { county: '', district: '', latitude: '', longitude: '' };
const placeOf = (item: ManagedListing): ListingLocation => item.location ? { county: item.location.county, district: item.location.district,
  latitude: item.location.latitude === null ? '' : item.location.latitude.toFixed(2), longitude: item.location.longitude === null ? '' : item.location.longitude.toFixed(2) } : NO_PLACE;
const samePlace = (a: ListingLocation, b: ListingLocation) => a.county === b.county && a.district === b.district && a.latitude === b.latitude && a.longitude === b.longitude;
const labels: Record<ManagedListing['status'], string> = {
  DRAFT: '草稿', PENDING_CONFIRMATION: '待確認', ACTIVE: '在售', RESERVED: '已保留',
  SOLD: '已售出', REMOVED: '已移除', EXPIRED: '已失效',
};
type Props = { api: ReturnType<typeof createApi>; apiUrl: string; userId: number; token: string; onClose: () => void; closeRequestRef?: {current:(()=>void)|null} };

export function MyListingsScreen({ api, apiUrl, userId, token, onClose, closeRequestRef }: Props) {
  const { width, fontScale } = useWindowDimensions();
  const compactCardActions = width >= 390 && fontScale < 1.3;
  const [menuId,setMenuId]=useState<string|null>(null);
  const [tab, setTab] = useState<ManagementTab>('在售');
  const [rows, setRows] = useState<ManagedListing[]>([]), [cursor, setCursor] = useState<string | null>(null);
  // `loading` is only a seller action (mutate) in flight: it disables the buttons. A read that is
  // waiting to try again must never hold it, or 上下架 would stop answering while offline.
  const [loading, setLoading] = useState(false), [reading, setReading] = useState(false),
    [connection, setConnection] = useState<'' | 'trouble' | 'down'>(''),
    [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<string | null>(null), [title, setTitle] = useState(''),
    [description, setDescription] = useState(''), [price, setPrice] = useState('');
  const [place, setPlace] = useState<ListingLocation>(NO_PLACE), [placeOnMap, setPlaceOnMap] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [expiryId, setExpiryId] = useState<string | null>(null),[expiryDate,setExpiryDate]=useState('');
  const alive = useRef(true), sequence = useRef(0), running = useRef(false);
  const stopRead = useRef<(() => void) | null>(null), rowsRef = useRef<ManagedListing[]>([]);
  // A read that lands while the seller is editing, choosing a date or in the action menu is held
  // here and only shown once that is closed, so it cannot clear typed words or swap the item
  // under their fingers. A mutate drops it: the seller's own newer answer wins.
  const held = useRef<{ items: ManagedListing[]; nextCursor: string | null; next?: string } | null>(null);
  const busyScreen = useRef(false);
  busyScreen.current = editing !== null || expiryId !== null || menuId !== null;
  const wake = useNativeWake(true);

  function showPage(page: { items: ManagedListing[]; nextCursor: string | null }, next?: string) {
    const merged = next ? [...new Map([...rowsRef.current, ...page.items].map(item => [item.id, item])).values()] : page.items;
    rowsRef.current = merged; setRows(merged); setCursor(page.nextCursor);
  }
  function dropRead() {
    sequence.current++; stopRead.current?.(); stopRead.current = null; held.current = null;
    if (alive.current) { setReading(false); setConnection(''); }
  }
  // Only this read tries again by itself (1, 3, 8 seconds, then every 30 seconds, at once back in
  // front). What is already shown, and where the list is scrolled to, stays. 401 and 429 are the
  // server's answer, not a lost connection, so keepReading reports them once and stops.
  function load(next?: string, after?: (page: { items: ManagedListing[]; nextCursor: string | null } | null) => void) {
    if (running.current) return;
    dropRead(); setReading(true); if (!after) setError('');
    const request = sequence.current, gone = () => !alive.current || request !== sequence.current;
    stopRead.current = keepReading(async get => {
      const page = parseManagedListingPage(await get(signal =>
        api<unknown>('/listings/mine?limit=50' + (next ? '&cursor=' + next : ''), { signal })), userId, apiUrl, __DEV__);
      if (next && page.nextCursor === next) throw new ManagedListingError('商品分頁未前進，請重新載入。');
      return page;
    }, {
      done: page => { if (gone()) return; stopRead.current = null; setReading(false); setConnection(''); if (!after) setError('');
        if (busyScreen.current) held.current = { ...page, next };
        else if (after) { // A re-check merges the first page into what is shown; loaded pages stay.
          const merged = [...new Map([...rowsRef.current, ...page.items].map(item => [item.id, item])).values()];
          rowsRef.current = merged; setRows(merged);
        } else showPage(page, next);
        after?.(page); },
      failed: failure => { if (gone()) return; setReading(false); setConnection('');
        if (after) { after(null); return; }
        setError(failure instanceof ManagedListingError ? failure.message :
          failure instanceof ApiError && failure.status === 401 ? '登入已失效，請重新登入。' : '無法取得我的商品，請確認連線後重試。'); },
      trouble: () => { if (!gone()) setConnection('trouble'); },
      down: () => { if (gone()) return; setReading(false); if (!after) setError(''); setConnection('down'); after?.(null); },
    }, wake);
  }
  useEffect(() => { alive.current = true; load();
    return () => { alive.current = false; sequence.current++; stopRead.current?.(); stopRead.current = null; }; }, []);
  // The held read is shown as soon as editing, the date choice and the menu are all closed.
  useEffect(() => { if (busyScreen.current || !held.current) return;
    const page = held.current; held.current = null; showPage(page, page.next); }, [editing, expiryId, menuId]);

  // A change is sent exactly once, whatever happens to it: it never goes through keepReading.
  // Starting one cancels any read still waiting to try again, so a late read cannot overwrite
  // the seller's own result.
  async function mutate(item: ManagedListing, path: string, method: 'POST' | 'PATCH' | 'PUT', body: object,
    expectedStatus: ManagedListing['status'] | null, success: string) {
    if (running.current) return;
    dropRead();
    let recheck = false;
    running.current = true; setLoading(true); setError(''); setNotice('');
    try {
      const updated = parseManagedListing(await api<unknown>(path, { method, body: JSON.stringify(body) }), userId, apiUrl, __DEV__);
      if (updated.id !== item.id || updated.version !== item.version + 1 || expectedStatus && updated.status !== expectedStatus)
        throw new ManagedListingError('伺服器回傳版本或狀態不符，請重新載入。');
      if (alive.current) { rowsRef.current = rowsRef.current.map(row => row.id === item.id ? updated : row);
        setRows(rowsRef.current); setEditing(null); setExpiryId(null); setNotice(success); }
    } catch (failure) {
      // An answer cut off halfway is not the product's fault: it is the same
      // unknown as a lost connection or a 502, never 資料不正確. 409 and an
      // explicit server refusal keep their own words.
      const unknown = outcomeUnknown(failure, new ManagedListingError().message);
      if (alive.current) setError(failure instanceof ApiError && failure.status === 409 ? '商品已被更新；請重新載入後再操作。' :
        unknown ? UNKNOWN_COPY :
        failure instanceof ManagedListingError ? failure.message : '操作結果尚未確認，請重新載入最新狀態；勿連續重送。');
      if (unknown) recheck = true;
    } finally { running.current = false; if (alive.current) setLoading(false); }
    // Sent once, then only read again (GET /listings/mine through load): the
    // change itself is never resent. Editing keeps its typed words because
    // the read is held while the editor is open.
    if (recheck && alive.current) load(undefined, page => {
      if (!alive.current) return;
      const verdict = judgeOutcome(item, expectedStatus, page?.items.find(row => row.id === item.id));
      if (verdict === 'done') { setError(''); setNotice(outcomeCopy(verdict, success)); }
      else setError(outcomeCopy(verdict, success));
    });
  }
  function editorDirty() {
    const item=rows.find(row=>row.id===editing);
    return !!item&&(title!==item.title||description!==(item.description??'')||price!==(item.price===null?'':String(item.price))||!samePlace(place,placeOf(item)));
  }
  function leaveEditor(next:()=>void) {
    if(loading)return;
    if(!editorDirty()){next();return;}
    Alert.alert('尚有未儲存的商品修改','離開會捨棄目前編輯文字，商品資料不會更新。',[
      {text:'繼續編輯',style:'cancel'},
      {text:'捨棄修改並離開',style:'destructive',onPress:next},
    ]);
  }
  useEffect(()=>{
    if(!closeRequestRef)return;
    // Android back leaves the editor or the expiry choice first (返回是回到上一步), and only then 我的商品.
    closeRequestRef.current=()=>editing?leaveEditor(()=>setEditing(null)):expiryId?setExpiryId(null):leaveEditor(onClose);
    return()=>{closeRequestRef.current=null;};
  },[closeRequestRef,onClose,loading,editing,expiryId,title,description,price,place,rows]);
  function openEditor(item:ManagedListing) {
    if(editing===item.id)return;
    leaveEditor(()=>{setExpiryId(null);setEditing(item.id);setTitle(item.title);setDescription(item.description??'');setPrice(item.price===null?'':String(item.price));setPlace(placeOf(item));setPlaceOnMap(false);});
  }
  function openExpiry(item:ManagedListing) {
    leaveEditor(()=>{setEditing(null);setExpiryDate('');setExpiryId(item.id);});
  }
  function askStatus(item: ManagedListing, action: 'reserve' | 'release' | 'sold' | 'remove', next: ManagedListing['status']) {
    const name = action === 'reserve' ? '標記已保留' : action === 'release' ? '恢復在售' : action === 'sold' ? '標記已售出' : '移除商品';
    Alert.alert(`確認${name}？`, (action === 'remove' ? '移除後不會在探索地圖顯示，且無法從 App 恢復。' : `只會更改「${item.title}」的狀態。`) + (editorDirty() ? ' 未儲存的商品修改不會套用。' : ''), [
      { text: '取消', style: 'cancel' }, { text: name, style: action === 'remove' ? 'destructive' : 'default',
        onPress: () => void mutate(item, `/listings/${item.id}/status`, 'POST', { expectedVersion: item.version, action }, next, `「${item.title}」已${name}。`) },
    ]);
  }
  function extend(item: ManagedListing, date: string) {
    setExpiryDate(date);
    Alert.alert('確認延長刊登？', `新失效日期：${date}。${mapShownUntilEnd(item) ? '地圖顯示會一起延長。' : ''}`, [
      { text: '取消', style: 'cancel' }, { text: '確認延長',
        onPress: () => void mutate(item, `/listings/${item.id}/extend`, 'POST', { expectedVersion: item.version, expiryDate: date },
          item.status === 'EXPIRED' ? 'ACTIVE' : item.status, `「${item.title}」已延長至 ${date}。`) },
    ]);
  }
  function save(item: ManagedListing) {
    try {
      const moved = !samePlace(place, placeOf(item));
      if (moved && (!place.county || !place.district || !place.latitude || !place.longitude)) throw new ManagedListingError('請完成商品地點：輸入地址、選行政區或在地圖放上大頭針。');
      // A new location shows on the map only with the seller's explicit choice right here.
      const canShow = ['ACTIVE', 'RESERVED'].includes(item.status) && managementTab(item, Date.now()) !== '已失效';
      const body = { ...listingEditBody(item, title, description, price), ...(moved ? { location: { county: place.county, district: place.district,
        latitude: Number(place.latitude), longitude: Number(place.longitude) }, ...(canShow ? { mapDisplay: placeOnMap } : {}) } : {}) };
      void mutate(item, `/listings/${item.id}`, 'PATCH', body, item.status, moved && canShow && placeOnMap ? `「${item.title}」資料已更新，地圖顯示新的大約位置。` : `「${item.title}」資料已更新。`);
    }
    catch (failure) { setError(failure instanceof Error ? failure.message : '請確認商品資料。'); }
  }
  function mapPresence(item: ManagedListing, display: boolean) {
    if(editorDirty()){setError('請先儲存或取消編輯，再調整地圖顯示。');return;}
    Alert.alert(display ? '在地圖顯示商品的大約位置？' : '停止在地圖顯示？',
      display ? '只顯示約 2 公里範圍，不是你的即時定位。會顯示到這次刊登結束（賣出、下架或到期），延長刊登會一起延長，隨時可以停止。' : '停止地圖顯示，商品刊登與聊天仍保留。', [
        { text: '取消', style: 'cancel' },
        { text: display ? '在地圖顯示' : '停止顯示', onPress: () => void mutate(item, `/listings/${item.id}/map-presence`, 'PUT',
          display ? { expectedVersion: item.version, display, consentToMap: true, untilListingEnd: true } : { expectedVersion: item.version, display: false },
          item.status, display ? '已在地圖顯示，到這次刊登結束為止。' : '已停止地圖顯示。') },
      ]);
  }
  async function share(item: ManagedListing) {
    try {
      const url = listingShareUrl(item, apiUrl, __DEV__);
      if (!url) return;
      await Share.share({ message: listingShareMessage(item, url), title: item.title });
    } catch { Alert.alert('分享失敗', '無法開啟分享選單，請稍後重試。'); }
  }
  const now = Date.now(), visible = rows.filter(item => managementTab(item, now) === tab);
  const action = (label: string, press: () => void, danger = false, compact = false) => <Pressable accessibilityRole="button" disabled={loading} onPress={press}
    style={[s.action, compact && s.compactAction, danger && s.dangerAction, loading && s.disabled]}><Text style={[s.actionText, compact && s.compactActionText, danger && s.dangerText]}>{label}</Text></Pressable>;
  const cardAction = (label: string, press: () => void, danger = false) => action(label, press, danger, compactCardActions);
  return <SafeAreaView style={s.screen}><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}>
    <View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="關閉我的商品" accessibilityHint="返回我的頁面"
      onPress={()=>leaveEditor(onClose)} style={s.closeButton}><Text style={s.closeGlyph}>×</Text></Pressable>
      <Text accessibilityRole="header" style={s.heading}>我的商品</Text><View style={s.headerSpacer} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /></View>
    <ScrollView horizontal style={s.tabRail} showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs}>{MANAGEMENT_TABS.map(name => <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: tab === name }}
      onPress={() => {if(name!==tab)leaveEditor(() => { setTab(name); setEditing(null); setExpiryId(null); });}} style={[s.tab, tab === name && s.activeTab]}><Text style={[s.tabText, tab === name && s.activeTabText]}>{name} ({rows.filter(item => managementTab(item, now) === name).length})</Text></Pressable>)}</ScrollView>
    {!!cursor && <Text style={s.summary}>本頁「{tab}」已載入 {visible.length} 件；全部狀態共已載入 {rows.length} 件，還有更多。</Text>}
    {!!notice && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {menuId&&(()=>{const item=rows.find(row=>row.id===menuId);if(!item)return null;const available=managementTab(item,now)!=='已失效',actions:NativeMenuAction[]=[];
 const add=(label:string,run:()=>void,destructive=false)=>actions.push({label,destructive,onPress:()=>{setMenuId(null);run();}});
 if(listingShareUrl(item,apiUrl,__DEV__))add('分享連結',()=>void share(item));
 if(['ACTIVE','RESERVED'].includes(item.status)&&available&&item.location){if(!mapShownUntilEnd(item,now))add('在地圖顯示',()=>mapPresence(item,true));if(mapShown(item,now))add('停止地圖顯示',()=>mapPresence(item,false));}
 if(['DRAFT','ACTIVE','RESERVED','EXPIRED'].includes(item.status)){

 if(item.status==='ACTIVE'&&managementTab(item,now)==='在售')add('標記保留',()=>askStatus(item,'reserve','RESERVED'));
 if(item.status==='RESERVED'&&managementTab(item,now)==='已保留')add('恢復在售',()=>askStatus(item,'release','ACTIVE'));
 if(['ACTIVE','RESERVED'].includes(item.status)&&available)add('標記售出',()=>askStatus(item,'sold','SOLD'));
 if(['ACTIVE','RESERVED','EXPIRED'].includes(item.status))add('延長期限',()=>openExpiry(item));
 add('移除商品',()=>askStatus(item,'remove','REMOVED'),true);
 }
 return <NativeActionMenu title={item.title} actions={actions} onClose={()=>setMenuId(null)}/>;})()}
    <FlatList data={visible} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS==='ios'?'interactive':'on-drag'} contentContainerStyle={s.list}
      ListEmptyComponent={!reading && !connection && !error ? <Text style={s.muted}>這個狀態目前沒有已載入商品{cursor ? '；可繼續載入更多。' : '。'}</Text> : null}
      renderItem={({ item }) => <View style={s.card}>
        <View style={s.cardTop}><View style={s.photoShell}>{item.media[0] ? <PrivateListingPhoto thumbnailUrl={item.media[0].thumbnailUrl} apiUrl={apiUrl} token={token}
          label={`${item.title}商品縮圖`} style={s.photo} /> : <View style={s.photo}><Text style={s.muted}>無照片</Text></View>}</View>
          <View style={s.info}><Text style={s.title}>{item.title}</Text>
            <Text style={s.price}>{item.price === null ? '售價未填' : item.price === 0 ? '免費贈送' : `NT$ ${groupedNumber(item.price)}`}</Text>
            <View style={s.statusRow}><Text style={[s.statusBadge, managementTab(item, now) === '在售' && s.activeStatusBadge]}>{managementTab(item, now) === '已失效' && item.status !== 'EXPIRED' ? '已失效 · 日期已過' : labels[item.status]}</Text>
              <Text style={s.muted}>{item.condition === 'USED' ? '二手' : '新品'}</Text></View>
            <Text style={s.muted}>{item.location ? `${item.location.county}${item.location.district}` : '地點未填'}{item.expiresAt ? ` · 至 ${item.expiresAt.slice(0, 10)}` : ''}</Text></View></View>
        <ProductInterest kind="listing" id={item.id} compact readOnly/>
        {detailId === item.id && !!item.description && <Text style={s.body}>{item.description}</Text>}
        <Text style={s.muted}>{mapStatusText(item, now)}</Text>
        {detailId === item.id && <Text style={s.muted}>分類：{item.category ?? '未分類'} · 建立日期：{item.createdAt.slice(0, 10)} · 商品編號：{item.id}</Text>}
        <View style={s.actions}><View style={{flex:1}}>{cardAction(detailId === item.id ? '收合詳情' : '查看詳情', () => setDetailId(current => current === item.id ? null : item.id))}</View>{(()=>{
          const state=managementTab(item,now);
          const primary=state==='已失效'?{label:'延長期限',run:()=>openExpiry(item)}:['DRAFT','ACTIVE','RESERVED'].includes(item.status)?{label:'編輯資訊',run:()=>openEditor(item)}:null;
          return primary&&<View style={{flex:1}}><Pressable accessibilityRole="button" disabled={loading} onPress={primary.run} style={[s.action,s.primaryAction,loading&&s.disabled]}><Text style={[s.actionText,s.primaryText]}>{primary.label}</Text></Pressable></View>;
        })()}<Pressable accessibilityRole="button" accessibilityLabel={item.title+'的更多操作'} disabled={loading} onPress={()=>setMenuId(item.id)} style={s.moreButton}><Text style={s.actionText}>•••</Text></Pressable></View>
        {managementTab(item, now) === '已失效' && <Text style={s.muted}>此商品已失效；請先延長期限，再編輯或繼續刊登。</Text>}
        {item.publishedAt && !['ACTIVE', 'RESERVED'].includes(item.status) && <Text style={s.muted}>分享連結仍可複製，但其他人只會看到「已停止刊登」。</Text>}
        {editing === item.id && <View style={s.editor}><Text style={s.subheading}>編輯商品資訊</Text>
          <Text style={s.fieldLabel}>商品名稱</Text><TextInput placeholderTextColor={iosColors.secondaryLabel} accessibilityLabel="編輯商品名稱" value={title} onChangeText={setTitle} maxLength={100} style={s.input} />
          <Text style={s.fieldLabel}>商品說明</Text><TextInput placeholderTextColor={iosColors.secondaryLabel} accessibilityLabel="編輯商品說明" value={description} onChangeText={setDescription} multiline scrollEnabled maxLength={3000} style={[s.input, s.description]} />
          <Text style={s.fieldLabel}>售價（NT$，0 代表免費贈送）</Text><TextInput placeholderTextColor={iosColors.secondaryLabel} accessibilityLabel="編輯商品售價，新臺幣" value={price} onChangeText={setPrice} keyboardType="decimal-pad" style={s.input} />
          <Text style={s.fieldLabel}>商品地點</Text>
          <ListingLocationPicker api={api} value={place} disabled={loading} onChange={next => { setPlace(next); setPlaceOnMap(false); }} />
          {!samePlace(place, placeOf(item)) && ['ACTIVE', 'RESERVED'].includes(item.status) && managementTab(item, now) !== '已失效' &&
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: placeOnMap }} disabled={loading} onPress={() => setPlaceOnMap(on => !on)} style={s.check}>
              <Text style={s.body}>{placeOnMap ? '☑' : '☐'} 在地圖顯示新的大約位置（到這次刊登結束）</Text></Pressable>}
          <View style={s.actions}>{action('取消編輯', () => leaveEditor(()=>setEditing(null)))}{action('儲存修改', () => save(item))}</View>
          <View style={s.dangerZone}><Text style={s.subheading}>移除商品</Text><Text style={s.muted}>移除會停止刊登，未儲存的修改不會套用。此操作需再次確認。</Text>{action('移除商品',()=>askStatus(item,'remove','REMOVED'),true)}</View>
          <Text style={s.subheading}>額外選項</Text>
          {item.media.find(media => media.capturePurpose !== 'AI_MARKETING') && ['ACTIVE', 'RESERVED'].includes(item.status) &&
            <MarketingAssistant api={api} apiUrl={apiUrl} token={token} listingId={item.id}
              sourceMediaId={item.media.find(media => media.capturePurpose !== 'AI_MARKETING')!.id}
              beforeStart={async () => { if (title !== item.title || description !== (item.description ?? '') ||
                price !== (item.price === null ? '' : String(item.price))) {
                setError('請先儲存商品資訊，再使用行銷小助手。'); return false; } return true; }}
              onApproved={() => load()} />}</View>}
        {expiryId === item.id && <View style={s.editor}><Text style={s.subheading}>選擇新的失效日期</Text>{expiryDate?<><Text style={s.body}>已選日期：{expiryDate}</Text><View style={s.actions}>{action('取消延長',()=>setExpiryId(null))}{action('重新選擇日期',()=>setExpiryDate(''))}{action('確認延長',()=>extend(item,expiryDate))}</View></>:<ListingExpiryPicker value={earliestExtensionDate(item.expiresAt)} minimumDateValue={earliestExtensionDate(item.expiresAt)} onApply={date => extend(item, date)} onCancel={() => setExpiryId(null)} />}</View>}
      </View>}
      ListFooterComponent={<View style={s.footer}>{cursor && action('載入更多我的商品', () => load(cursor))}{reading && <ActivityIndicator accessibilityLabel="載入我的商品中" />}
        {action('重新載入', () => void load())}</View>} />
  </KeyboardAvoidingView>
    <ConnectionBanner text={!error && connection ? (connection === 'trouble'
      ? READ_COPY.reconnecting[0] : READ_COPY[rows.length ? 'kept' : 'fresh'][0]) : ''} />
  </SafeAreaView>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: iosColors.background },
  header: { minHeight: 56, paddingHorizontal: iosSpacing.md, paddingVertical: iosSpacing.xs, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: iosColors.separator },
  closeButton: { width: minimumTapSize, height: minimumTapSize, alignItems: 'center', justifyContent: 'center' },
  closeGlyph: { ...iosType.title2, color: iosColors.label }, headerSpacer: { width: minimumTapSize },
  heading: { ...iosType.headline, color: iosColors.label, fontWeight: '700' }, subheading: { ...iosType.headline, color: iosColors.label },
  fieldLabel: { ...iosType.subheadline, color: iosColors.label, fontWeight: '600' },
  tabRail: { flexGrow: 0 },
  tabs: { flexDirection: 'row', alignItems: 'center', gap: iosSpacing.xs, paddingHorizontal: iosSpacing.lg },
  tab: { minHeight: minimumTapSize, justifyContent: 'center', paddingHorizontal: iosSpacing.sm, borderRadius: iosRadius.pill, backgroundColor: iosColors.surface },
  activeTab: { backgroundColor: iosColors.tint }, tabText: { ...iosType.footnote, color: iosColors.secondaryLabel },
  activeTabText: { color: iosColors.white, fontWeight: '700' },
  summary: { ...iosType.footnote, color: iosColors.secondaryLabel, paddingHorizontal: iosSpacing.lg, paddingVertical: iosSpacing.sm },
  list: { paddingHorizontal: iosSpacing.lg, paddingTop: iosSpacing.xs, paddingBottom: iosSpacing.xxl, gap: iosSpacing.md },
  card: { padding: iosSpacing.md, borderRadius: iosRadius.card, backgroundColor: iosColors.surface, gap: iosSpacing.sm, ...iosShadow },
  cardTop: { flexDirection: 'row', gap: iosSpacing.sm }, photoShell: { width: 86, height: 86, overflow: 'hidden' }, photo: { width: 86, height: 86, borderRadius: iosRadius.control, backgroundColor: iosColors.surfaceSecondary, justifyContent: 'center', alignItems: 'center' },
  info: { flex: 1, gap: iosSpacing.xxs }, title: { ...iosType.headline, color: iosColors.label },
  statusRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: iosSpacing.xxs },
  statusBadge: { ...iosType.caption, color: iosColors.secondaryLabel, backgroundColor: iosColors.surfaceSecondary, paddingHorizontal: 6, paddingVertical: 2, borderRadius: iosRadius.small, overflow: 'hidden' },
  activeStatusBadge: { color: iosColors.brand, backgroundColor: iosColors.brandSoft },
  price: { ...iosType.headline, color: iosColors.tint }, body: { ...iosType.subheadline, color: iosColors.label },
  muted: { ...iosType.footnote, color: iosColors.secondaryLabel }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: iosSpacing.xs },
  action: { minHeight: minimumTapSize, paddingHorizontal: iosSpacing.md, borderRadius: iosRadius.control, justifyContent: 'center', alignItems: 'center', backgroundColor: iosColors.tintSoft },
  actionText: { ...iosType.subheadline, color: iosColors.tint, fontWeight: '700' }, dangerAction: { backgroundColor: iosColors.dangerSoft },
  primaryAction: { alignSelf:'stretch', alignItems:'center', backgroundColor:iosColors.tint }, primaryText: { color:iosColors.white },
  moreButton: { minHeight:minimumTapSize,minWidth:minimumTapSize,alignItems:'center',justifyContent:'center',borderRadius:iosRadius.control },
  compactAction: { paddingHorizontal: iosSpacing.xs }, compactActionText: { ...iosType.footnote, fontWeight: '700' },
  dangerText: { color: iosColors.danger }, disabled: { opacity: 0.45 },
  editor: { gap: iosSpacing.sm, borderTopColor: iosColors.separator, borderTopWidth: StyleSheet.hairlineWidth, padding: iosSpacing.md, backgroundColor: iosColors.surfaceSecondary, borderRadius: iosRadius.control },
  dangerZone: {padding:iosSpacing.md,gap:iosSpacing.sm,borderRadius:iosRadius.control,backgroundColor:iosColors.dangerSoft},
  check: { minHeight: minimumTapSize, justifyContent: 'center' },
  input: { minHeight: 50, borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator, borderRadius: iosRadius.control, backgroundColor: iosColors.surface, padding: iosSpacing.sm, ...iosType.body, color: iosColors.label },
  description: { height: 110, textAlignVertical: 'top' }, footer: { gap: iosSpacing.sm, alignItems: 'center', padding: iosSpacing.md },
  notice: { ...iosType.footnote, color: iosColors.brand, backgroundColor: iosColors.brandSoft, marginHorizontal: iosSpacing.lg, padding: iosSpacing.sm, borderRadius: iosRadius.control },
  error: { ...iosType.footnote, color: iosColors.danger, backgroundColor: iosColors.dangerSoft, marginHorizontal: iosSpacing.lg, padding: iosSpacing.sm, borderRadius: iosRadius.control },
});
