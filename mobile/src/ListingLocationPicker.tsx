import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Location from 'expo-location';
import { Map as NativeMap, Camera, GeoJSONSource, Layer, type CameraRef } from '@maplibre/maplibre-react-native';
import type { createApi } from './api';
import { NativeActionMenu } from './NativeActionMenu';
import { TAIWAN_DISTRICTS } from './taiwanAdministrativeDistricts';
import { libertyZhHantStyle } from './libertyZhHantStyle';
import { approximateListingPoint, type ListingLocation } from './listingLocation';
import { areaAt, findPlaces, publicArea, type Area, type PlaceHit } from './listingPlace';
import { iosColors, iosRadius, iosSpacing, iosType, minimumTapSize } from './iosTheme';

// onMapTouch: true while a finger is on the map, so the screen around it stops scrolling. On Android a scrolling parent
// otherwise takes every vertical drag and the map only moves sideways (seen in the 2.0.27 walk on 12/5).
type Props = { value: ListingLocation; onChange: (value: ListingLocation) => void; disabled: boolean; api: ReturnType<typeof createApi>; onMapTouch?: (touching: boolean) => void };
type Point = [number, number];
const EMPTY: ListingLocation = { county: '', district: '', latitude: '', longitude: '' };

// One location, three ways in: an address, the county/district menus, or the
// map. The pin stays at the centre of the map and the seller moves the map
// under it (or taps a spot); every change fills the menus from the pin, so the
// three can never disagree. Only the ~2 km grid point is saved.
export function ListingLocationPicker({ value, onChange, disabled, api, onMapTouch }: Props) {
  const camera = useRef<CameraRef>(null), ticket = useRef(0), latest = useRef(value);
  latest.current = value;
  const saved: Point | null = value.latitude && value.longitude && Number.isFinite(Number(value.latitude)) && Number.isFinite(Number(value.longitude))
    ? [Number(value.longitude), Number(value.latitude)] : null;
  const [pin, setPin] = useState<Point | null>(saved);
  const [query, setQuery] = useState(''), [hits, setHits] = useState<PlaceHit[]>([]);
  const [busy, setBusy] = useState(''), [hint, setHint] = useState(''), [error, setError] = useState('');
  // The district lookup failed: the seller names the county/district, and the menus then leave the pin where it is.
  const [manualArea, setManualArea] = useState(false);
  const [choice, setChoice] = useState<'county' | 'district' | null>(null);
  const [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);

  // A draft restore or 清除地點 from outside moves the pin (and so the map) too.
  useEffect(() => {
    if (!saved) { setPin(null); return; }
    setPin(old => {
      if (old) {
        const grid = approximateListingPoint(old[0], old[1]);
        if (grid.latitude === value.latitude && grid.longitude === value.longitude) return old;
      }
      camera.current?.jumpTo({ center: saved });
      return saved;
    });
  }, [value.latitude, value.longitude]);

  // Every action takes a ticket when it starts; a slower, older one can then never overwrite a newer choice.
  const begin = (state = '') => { setBusy(state); setError(''); setHint(''); setHits([]); return ++ticket.current; };
  const current = (mine: number) => mine === ticket.current;
  // A lookup that answers after the picker is gone must not change the form any more.
  useEffect(() => () => { ticket.current++; }, []);

  async function place(mine: number, point: Point, options: { area?: Area; zoom?: number; note?: string; centred?: boolean } = {}) {
    let grid: Pick<ListingLocation, 'latitude' | 'longitude'>;
    try { grid = approximateListingPoint(point[0], point[1]); } catch { setBusy(''); setError('請選擇台灣範圍內的商品位置。'); return; }
    setPin(point); setManualArea(false);
    if (options.note) setHint(options.note);
    // The pin is drawn at the map centre, so the map always moves to the chosen point.
    if (!options.centred) camera.current?.flyTo({ center: point, ...(options.zoom ? { zoom: options.zoom } : {}), duration: 600 });
    if (options.area?.county && options.area.district) { setBusy(''); onChange({ ...options.area, ...grid }); return; }
    // Until the district at the new point is known, none is kept: a new point can never be saved with the old district.
    onChange({ county: '', district: '', ...grid });
    setBusy('area');
    const area = await areaAt(api, point[1], point[0]);
    if (!current(mine)) return;
    setBusy('');
    if (area) onChange({ ...area, ...grid });
    else { setManualArea(true); setError('行政區查詢暫時連不上，請在上方選擇這個位置的縣市與行政區。'); }
  }

  // The first pin also zooms in, so the ~2 km public area is visible.
  const pointTo = (point: Point, centred = false) => { const mine = begin(); setQuery(''); void place(mine, point, { centred, ...(pin ? {} : { zoom: 13 }) }); };

  async function search() {
    if (disabled || busy || query.trim().length < 2) return;
    const mine = begin('search');
    try {
      const found = await findPlaces(api, query);
      if (!current(mine)) return;
      if (!found.length) { setBusy(''); setError('找不到這個地點，換個寫法或直接在地圖上點選。'); return; }
      if (found.length === 1 || !found[0].county) { await place(mine, [found[0].longitude, found[0].latitude], { area: found[0], zoom: 13 }); return; }
      setBusy(''); setHits(found);
    } catch { if (current(mine)) { setBusy(''); setError('地址查詢暫時連不上，可以直接點地圖或移動地圖選位置。'); } }
  }

  function pick(hit: PlaceHit) { const mine = begin(); void place(mine, [hit.longitude, hit.latitude], { area: hit, zoom: 13 }); }

  async function chooseCounty(name: string) {
    if (manualArea && pin) { onChange({ ...latest.current, county: name, district: '' }); return; }
    const mine = begin(); setQuery('');
    onChange({ ...EMPTY, county: name }); setPin(null);
    try {
      const [hit] = await findPlaces(api, name, undefined, true);
      if (current(mine) && hit?.county === name) camera.current?.flyTo({ center: [hit.longitude, hit.latitude], zoom: 10, duration: 600 });
    } catch { /* the map stays where it is; the seller can still tap it */ }
  }

  async function chooseDistrict(name: string) {
    const area = { county: latest.current.county, district: name };
    if (manualArea && pin) { onChange({ ...latest.current, ...area }); setManualArea(false); setError(''); return; }
    const mine = begin('search'); setQuery('');
    onChange({ ...area, latitude: '', longitude: '' }); setPin(null);
    try {
      const hit = (await findPlaces(api, `${area.county}${area.district}`, undefined, true)).find(row => row.county === area.county && row.district === name);
      if (!current(mine)) return;
      if (hit) { await place(mine, [hit.longitude, hit.latitude], { area, zoom: 13, note: `已放在${name}中心，可以移動地圖調整位置。` }); return; }
    } catch { if (!current(mine)) return; }
    setBusy(''); setHint(`請在地圖上點選${name}裡的大約位置。`);
  }

  async function locate() {
    if (disabled || busy) return;
    const mine = begin('locate'); setQuery('');
    try {
      if (!(await Location.requestForegroundPermissionsAsync()).granted) { if (current(mine)) { setBusy(''); setError('沒有定位權限；可以輸入地址或在地圖上點選。'); } return; }
      const here = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (current(mine)) await place(mine, [here.coords.longitude, here.coords.latitude], { zoom: 13 });
    } catch { if (current(mine)) { setBusy(''); setError('無法取得目前位置；可以輸入地址或在地圖上點選。'); } }
  }

  const clear = () => { begin(); onChange(EMPTY); setPin(null); setManualArea(false); setQuery(''); };
  const where = value.county && value.district ? `${value.county}${value.district}` : value.county;

  return <View style={s.body}>
    <View style={s.searchRow}>
      <TextInput accessibilityLabel="輸入商品所在地址或地標" placeholder="輸入路名或地標" placeholderTextColor={iosColors.secondaryLabel}
        value={query} onChangeText={setQuery} editable={!disabled} returnKeyType="search" onSubmitEditing={() => void search()} maxLength={120} style={s.input} />
      <Pressable accessibilityRole="button" accessibilityLabel="搜尋地址" disabled={disabled || !!busy || query.trim().length < 2} onPress={() => void search()}
        style={[s.searchButton, (disabled || query.trim().length < 2) && s.dim]}>{busy === 'search' ? <ActivityIndicator color={iosColors.white} /> : <Text style={s.searchText}>搜尋</Text>}</Pressable>
    </View>
    {hits.length > 1 && <View style={s.hits}>{hits.map((hit, index) => <Pressable key={`${hit.latitude},${hit.longitude},${index}`} accessibilityRole="button"
      onPress={() => pick(hit)} style={s.hit}>
      <Text style={s.hitTitle} numberOfLines={2}>{hit.label}</Text><Text style={s.small}>{hit.county}{hit.district}</Text></Pressable>)}</View>}
    <View style={s.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={`縣市：${value.county || '未選擇'}`} style={s.menu} disabled={disabled} onPress={() => setChoice('county')}>
        <Text style={s.menuText}>{value.county || '選擇縣市'} ▾</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`行政區：${value.district || '未選擇'}`} style={[s.menu, !TAIWAN_DISTRICTS[value.county] && s.dim]}
        disabled={disabled || !TAIWAN_DISTRICTS[value.county]} onPress={() => setChoice('district')}><Text style={s.menuText}>{value.district || '選擇行政區'} ▾</Text></Pressable>
    </View>
    {!disabled && <View style={s.mapShell} onTouchStart={() => onMapTouch?.(true)} onTouchEnd={() => onMapTouch?.(false)} onTouchCancel={() => onMapTouch?.(false)}>
      <NativeMap key={attempt} style={s.map} mapStyle={libertyZhHantStyle} attribution onDidFailLoadingMap={() => setFailed(true)} onDidFinishLoadingMap={() => setFailed(false)}
        onPress={event => { const [longitude, latitude] = event.nativeEvent.lngLat; pointTo([longitude, latitude]); }}
        onRegionDidChange={event => { if (pin && event.nativeEvent.userInteraction) pointTo(event.nativeEvent.center as Point, true); }}>
        <Camera ref={camera} initialViewState={{ center: pin ?? [120.9, 23.7], zoom: pin ? 13 : 6 }} />
        {pin && <GeoJSONSource id="listing-public-area" data={publicArea(pin[0], pin[1])}>
          <Layer id="listing-public-area-fill" type="fill" paint={{ 'fill-color': iosColors.tint, 'fill-opacity': 0.14, 'fill-outline-color': iosColors.tint }} />
        </GeoJSONSource>}
      </NativeMap>
      {pin && <View pointerEvents="none" accessible accessibilityLabel="商品位置大頭針，在地圖中央" style={s.pinSlot}><View style={s.pin}><View style={s.pinHead} /><View style={s.pinStem} /></View></View>}
      <Pressable accessibilityRole="button" accessibilityLabel="使用目前位置" disabled={!!busy} onPress={() => void locate()} style={s.locate}>
        {busy === 'locate' ? <ActivityIndicator /> : <Text style={s.locateText}>目前位置</Text>}</Pressable>
    </View>}
    {failed && <Pressable accessibilityRole="button" style={s.menu} onPress={() => { setFailed(false); setAttempt(n => n + 1); }}><Text style={s.menuText}>重新載入地圖</Text></Pressable>}
    <Text accessibilityLiveRegion="polite" style={s.status}>{busy === 'area' ? '正在確認行政區…' : pin && where ? `商品位置：${where}附近` : pin ? '已放上大頭針' : '尚未選位置；可以先儲存草稿。'}</Text>
    {!!hint && <Text style={s.small}>{hint}</Text>}
    {!disabled && <Text style={s.small}>{pin
      ? '移動地圖讓大頭針對準商品位置，或點一下地圖、輸入路名或地標（不用填門牌）、選縣市行政區。淡藍色圓圈是公開位置的大約範圍：買家只看得到這一帶（約 2 公里），看不到大頭針的精確位置。'
      : '點一下地圖放上大頭針，或輸入路名或地標（不用填門牌）、選縣市行政區。買家只看得到約 2 公里的大約範圍。'}</Text>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {(value.county || pin) && !disabled && <Pressable accessibilityRole="button" style={s.clear} onPress={clear}><Text style={s.menuText}>清除地點</Text></Pressable>}
    {choice && <NativeActionMenu title={choice === 'county' ? '選擇縣市' : '選擇行政區'} onClose={() => setChoice(null)}
      actions={(choice === 'county' ? Object.keys(TAIWAN_DISTRICTS) : [...(TAIWAN_DISTRICTS[value.county] ?? [])]).map(label => ({ label, selected: value[choice] === label,
        onPress: () => { setChoice(null); void (choice === 'county' ? chooseCounty(label) : chooseDistrict(label)); } }))} />}
  </View>;
}

const s = StyleSheet.create({
  body: { gap: iosSpacing.sm },
  searchRow: { flexDirection: 'row', gap: iosSpacing.xs },
  input: { flex: 1, minHeight: minimumTapSize, borderRadius: iosRadius.control, backgroundColor: iosColors.surface, paddingHorizontal: iosSpacing.sm, ...iosType.body, color: iosColors.label },
  searchButton: { minHeight: minimumTapSize, minWidth: 72, borderRadius: iosRadius.control, backgroundColor: iosColors.tint, alignItems: 'center', justifyContent: 'center', paddingHorizontal: iosSpacing.sm },
  searchText: { ...iosType.subheadline, color: iosColors.white, fontWeight: '700' },
  hits: { borderRadius: iosRadius.control, backgroundColor: iosColors.surface, overflow: 'hidden' },
  hit: { minHeight: minimumTapSize, paddingHorizontal: iosSpacing.sm, paddingVertical: iosSpacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: iosColors.separator, justifyContent: 'center' },
  hitTitle: { ...iosType.subheadline, color: iosColors.label },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: iosSpacing.xs },
  menu: { minHeight: minimumTapSize, paddingHorizontal: iosSpacing.sm, borderRadius: iosRadius.control, backgroundColor: iosColors.surface, justifyContent: 'center' },
  menuText: { ...iosType.body, color: iosColors.tint },
  dim: { opacity: 0.5 },
  mapShell: { height: 300, borderRadius: iosRadius.card, overflow: 'hidden' },
  map: { flex: 1 },
  locate: { position: 'absolute', top: iosSpacing.sm, right: iosSpacing.sm, minHeight: minimumTapSize, paddingHorizontal: iosSpacing.sm, borderRadius: iosRadius.pill,
    backgroundColor: iosColors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: iosColors.separator },
  locateText: { ...iosType.footnote, color: iosColors.tint, fontWeight: '700' },
  // The pin's tip sits exactly on the map centre.
  pinSlot: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  pin: { width: 32, height: 44, alignItems: 'center', marginBottom: 44 },
  pinHead: { width: 28, height: 28, borderRadius: 14, backgroundColor: iosColors.danger, borderWidth: 3, borderColor: iosColors.white },
  pinStem: { width: 4, height: 14, marginTop: -2, borderRadius: 2, backgroundColor: iosColors.danger },
  status: { ...iosType.subheadline, color: iosColors.label, fontWeight: '600' },
  small: { ...iosType.footnote, color: iosColors.secondaryLabel },
  error: { ...iosType.footnote, color: iosColors.danger },
  clear: { alignSelf: 'flex-start', minHeight: minimumTapSize, justifyContent: 'center' },
});
