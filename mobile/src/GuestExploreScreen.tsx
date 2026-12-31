import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sourceDescription } from '../shared/sourceDescription';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ApiError, createApi } from './api';
import { guestReadApi } from './guestAccess';
import { NativeDiscovery } from './NativeDiscovery';
import { NativeProductActions } from './NativeProductActions';
import { NativeProductWishProvider } from './NativeProductWishes';
import { PublicProductInterestProvider, ProductInterest } from './ProductInterestView';
import { ListingDetailContent } from './ListingDetailContent';
import { ListingPhoto } from './ListingPhoto';
import { SafeAreaModal } from './SafeAreaModal';
import { parsePublicListing, type PublicListing } from './listingSearch';
import { discoveryPrice, productArea, parseNativeDiscovery, type DiscoveryProduct } from './discoveryData';
import { ProductRetailPriceInfo } from './ProductRetailPriceInfo';
import { useReportProductView } from './productView';
import { ScamLabel } from './ScamLabel';
import { parseStorefront, type Storefront } from './storefrontData';
import { iosColors as c } from './iosTheme';
import { keepReading, READ_COPY, type Get } from './readRetry';
import { useNativeWake } from './steadyRead';
import { chineseTime, groupedNumber } from '../shared/taiwanFormat';

// Always uses an anonymous API, even if an old session could not be restored.
// No private operation journals, push registration or personal feeds are mounted.
export function GuestExploreScreen({ apiUrl, active, onSignIn }: { apiUrl: string; active: boolean; onSignIn: () => void }) {
  const api = useMemo(() => guestReadApi(createApi(apiUrl, () => null, __DEV__)), [apiUrl]);
  const [detail, setDetail] = useState<PublicListing | DiscoveryProduct | null>(null);
  const [storefront, setStorefront] = useState<Storefront | null>(null), [issue, setIssue] = useState('');
  const generation = useRef(0), alive = useRef(true), stopStorefront = useRef<(() => void) | null>(null), wake = useNativeWake(active && !!detail);
  const dropStorefront = () => { stopStorefront.current?.(); stopStorefront.current = null; };
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; dropStorefront(); }; }, []);
  useEffect(() => { if (!active) { generation.current++; dropStorefront(); } }, [active]);
  const signIn = useCallback(() => onSignIn(), [onSignIn]);
  // 商品瀏覽次數: the inline source/external detail (a listing reports from ListingDetailContent).
  useReportProductView(apiUrl, detail && 'kind' in detail ? detail.kind : '', detail?.id ?? '',
    active && !storefront && !!detail && 'kind' in detail);
  async function open(product: DiscoveryProduct, get: Get) {
    dropStorefront(); const seq = ++generation.current;
    const value = product.kind === 'listing'
      ? parsePublicListing(await get(signal => api('/listings/' + product.id, { signal })), apiUrl, __DEV__, true)
      : parseNativeDiscovery(await get(signal => api('/discovery/products/' + product.kind + '/' + product.id, { signal })), apiUrl, __DEV__).items[0];
    if (!value || value.id !== product.id) throw Error('Other product');
    return () => { if (alive.current && generation.current === seq) { setStorefront(null); setIssue(''); setDetail(value); } };
  }
  // Stays with the shop until the connection is back; going back or opening something else drops the read.
  // A shop that is not there (404) is not retried, is never called a taken-down product, and says the
  // shop itself is no longer public or the link is invalid (board card 1470).
  function openStorefront(id: number) {
    dropStorefront(); const seq = ++generation.current; setIssue('');
    const mine = () => alive.current && generation.current === seq;
    stopStorefront.current = keepReading(async get => parseStorefront(await get(signal => api('/users/' + id + '/storefront', { signal })), id, apiUrl, __DEV__), {
      done: value => { if (mine()) { setStorefront(value); setIssue(''); } },
      failed: e => { if (mine()) setIssue(e instanceof ApiError && e.status === 404 ? READ_COPY.shopGone[0] : '公開賣場暫時無法讀取，請稍後重試。'); },
      trouble: () => { if (mine()) setIssue(READ_COPY.reconnecting[0]); },
      down: () => { if (mine()) setIssue(READ_COPY.fresh[0]); },
    }, wake);
  }
  function moreStorefront() {
    if (!storefront?.nextCursor) return;
    dropStorefront(); const id = storefront.seller.id, cursor = storefront.nextCursor, seq = ++generation.current;
    const mine = () => alive.current && generation.current === seq;
    stopStorefront.current = keepReading(async get => parseStorefront(await get(signal => api('/users/' + id + '/storefront?cursor=' + encodeURIComponent(cursor), { signal })), id, apiUrl, __DEV__), {
      done: next => { if (mine()) { setStorefront(prior => prior && prior.seller.id === id ? { ...next, items: [...new Map([...prior.items, ...next.items].map(item => [item.id, item])).values()] } : next); setIssue(''); } },
      failed: e => { if (mine()) setIssue(e instanceof ApiError && e.status === 404 ? READ_COPY.shopGone[0] : '更多商品暫時無法讀取，請重試。'); },
      trouble: () => { if (mine()) setIssue(READ_COPY.reconnecting[0]); },
      down: () => { if (mine()) setIssue(READ_COPY.kept[0]); },
    }, wake);
  }
  // 返回是回到上一步 (Hank 2026-12-03): back from a 賣場 goes to its product; a product opened from a 賣場 goes back to that 賣場.
  const trail = useRef<{ detail: PublicListing | DiscoveryProduct; storefront: Storefront }[]>([]);
  function closeDetail() { dropStorefront(); generation.current++; const previous = trail.current.pop(); if (previous) { setDetail(previous.detail); setStorefront(previous.storefront); setIssue(''); return; } setStorefront(null); setDetail(null); setIssue(''); }
  function back() { if (storefront) { dropStorefront(); generation.current++; setStorefront(null); setIssue(''); } else closeDetail(); }
  return <NativeProductWishProvider api={api} apiUrl={apiUrl} userId={null} onRequireLogin={signIn}><PublicProductInterestProvider read={api} onRequireLogin={signIn}>
    <View style={s.page}>
      <View style={s.header}><View style={{ flex: 1 }}><Text style={s.title}>探索</Text><Text style={s.note}>訪客瀏覽 · 不需要建立帳號</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="登入或建立帳號" style={s.signIn} onPress={signIn}><Text style={s.link}>登入／建立帳號</Text></Pressable></View>
      <NativeDiscovery hideIdentityHeader api={api} apiUrl={apiUrl} userId={null} onRequireLogin={signIn} active={active} onMap={() => {}} onOpen={open} onReports={signIn} />
      <Text style={s.footerNote}>公開商品可直接瀏覽；收藏、聯絡賣家與檢舉時才需要登入。</Text>
    </View>
    <SafeAreaModal visible={active && !!detail} animationType="slide" onRequestClose={back}>
      {storefront ? <View style={s.page}><View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="返回商品詳情" onPress={() => { dropStorefront(); generation.current++; setStorefront(null); setIssue(''); }} style={s.back}><Ionicons name="chevron-back" size={24} color={c.tint} /></Pressable><Text style={s.title}>{storefront.seller.name || '賣場'}</Text></View>
        <ScrollView contentContainerStyle={s.content}><Text style={s.note}>加入日期：{chineseTime(storefront.seller.joinedAt,'date','phone')}</Text><Text style={s.note}>電子郵件：{storefront.seller.emailVerified ? '已驗證' : '尚未驗證'}。不代表身分認證或交易保證。</Text>
          {storefront.items.map(item => <Pressable key={item.id} accessibilityRole="button" style={s.card} onPress={() => { dropStorefront(); generation.current++; if (detail) trail.current = [...trail.current, { detail, storefront }]; setStorefront(null); setDetail(item); }}><Text style={s.heading}>{item.title}</Text><Text style={s.price}>NT${groupedNumber(item.price)}</Text></Pressable>)}
          {!storefront.items.length && <Text style={s.note}>目前沒有販售中的商品。</Text>}
          {storefront.nextCursor && <Pressable accessibilityRole="button" style={s.signIn} onPress={moreStorefront}><Text style={s.link}>載入更多商品</Text></Pressable>}
          {!!issue && <Text accessibilityRole="alert" style={s.note}>{issue}</Text>}
          <Pressable accessibilityRole="button" onPress={signIn} style={s.signIn}><Text style={s.link}>登入後追蹤、檢舉或封鎖</Text></Pressable>
        </ScrollView></View> : detail && !('kind' in detail)
        ? <ListingDetailContent api={api} apiUrl={apiUrl} listing={detail} userId={0} error={issue} reasons={[]} onBack={closeDetail} onStorefront={() => openStorefront(detail.owner.id)} onReport={signIn} onContact={async () => signIn()} />
        : detail && 'kind' in detail && <View style={s.page}><View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="返回探索" style={s.back} onPress={closeDetail}><Ionicons name="chevron-back" size={24} color={c.tint} /></Pressable><Text style={s.title}>商品詳情</Text></View>
          <ScrollView contentContainerStyle={s.content}>{detail.photos.length ? detail.photos.map(photo => <ListingPhoto key={photo.id} uri={photo.url} label={detail.title + '商品照片'} detail style={s.photo} />) : <ListingPhoto label={detail.title} uri={detail.thumbnailUrl ?? undefined} detail style={s.photo} />}
            <Text style={s.heading}>{detail.title}</Text><ScamLabel url={detail.scamCaseUrl} detail /><Text style={s.price}>{discoveryPrice(detail)}</Text><Text style={s.note}>{productArea(detail)} · {detail.sourceLabel}</Text>
            <ProductRetailPriceInfo api={api} apiUrl={apiUrl} kind={detail.kind} id={detail.id} title={detail.title} price={detail.price??undefined} /><NativeProductActions product={{ kind: detail.kind, id: detail.id, title: detail.title }} price={discoveryPrice(detail)} apiUrl={apiUrl} /><ProductInterest kind={detail.kind} id={detail.id} />
            <Text style={s.heading}>商品說明</Text><Text style={s.body}>{detail.kind === 'source' ? sourceDescription(detail.description) : detail.description}</Text><Text style={s.note}>公開來源資料，庫存與品況仍需向賣家確認。</Text>
          </ScrollView><Pressable accessibilityRole="button" style={s.signIn} onPress={signIn}><Text style={s.link}>登入後詢問商品</Text></Pressable></View>}
    </SafeAreaModal>
  </PublicProductInterestProvider></NativeProductWishProvider>;
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.background }, header: { minHeight: 64, paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  title: { fontSize: 24, lineHeight: 32, fontWeight: '700', color: c.label }, heading: { fontSize: 20, lineHeight: 28, fontWeight: '700', color: c.label },
  note: { fontSize: 14, lineHeight: 21, color: c.secondaryLabel }, footerNote: { fontSize: 12, lineHeight: 18, color: c.secondaryLabel, paddingHorizontal: 16, paddingVertical: 6 },
  body: { fontSize: 17, lineHeight: 25, color: c.label }, price: { fontSize: 23, lineHeight: 30, color: c.tint, fontWeight: '700' },
  signIn: { minHeight: 48, padding: 12, justifyContent: 'center', borderRadius: 12, backgroundColor: c.tintSoft }, link: { color: c.tint, fontSize: 16, lineHeight: 23, fontWeight: '600' },
  back: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }, content: { padding: 16, gap: 14, paddingBottom: 28 },
  card: { padding: 16, borderRadius: 16, gap: 8, backgroundColor: c.surface }, photo: { width: '100%', height: 280, borderRadius: 16 },
});
