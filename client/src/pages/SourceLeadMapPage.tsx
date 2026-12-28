import { mapPoint, MAP_VIEW, INSETS, clusterMapPoints, placeCountLabels, type MapCluster } from '../lib/sourceLeadMap';
export { mapPoint };
import { sourceLocationLabel, parseLead, parseLeadMap, parseLeadPage, isLocatedLead, type SourceLead, type LocatedSourceLead, type SourceMapPoint } from '../lib/sourceLeadData';
import { sourceLeadNotice, sourceLeadText as text } from '../lib/sourceLeadCopy';
import { sourceDescription } from '../lib/sourceDescription';
import { sourceLeadPrice } from '../lib/sourceLeadPrice';
import { ApiFailure, publicApi } from '../lib/marketplaceApi';
import { ListingPhoto, ListingPhotoGallery } from '../components/ListingPhoto';
import { isUuid } from '../lib/listingBatch';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

// The server decides freshness (archive leads keep 14 days; DB records stay until a recheck withdraws them).
export function currentLead(lead: Pick<SourceLead, 'postedEarliestAt' | 'postedLatestAt' | 'checkedAt'>, now = Date.now()) {
  const lower = Date.parse(lead.postedEarliestAt ?? ''), upper = Date.parse(lead.postedLatestAt ?? ''), checked = Date.parse(lead.checkedAt);
  return Number.isFinite(lower) && Number.isFinite(upper) && Number.isFinite(checked) && lower <= upper && upper <= now && checked <= now;
}

// The list is read a page at a time; the map does not wait for it.
const LIST = '/source-leads?presentation=1&photos=2&approximate=1';

export default function SourceLeadMapPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Every place and the total come from one summary; `items` holds the list pages read so far.
  const [map, setMap] = useState<{ total: number; points: SourceMapPoint[] }>({ total: 0, points: [] });
  const [items, setItems] = useState<LocatedSourceLead[]>([]);
  const [more, setMore] = useState(false);
  // A lead opened from the map that the list has not reached yet.
  const [picked, setPicked] = useState<LocatedSourceLead | null>(null);
  const [failed, setFailed] = useState(false), [loaded, setLoaded] = useState(false), [busy, setBusy] = useState(true);
  const [retry, setRetry] = useState(0), [retryUntil, setRetryUntil] = useState(0), [clock, setClock] = useState(Date.now);
  const readMore = useRef<() => void>(() => {}), list = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null);
  const wanted = params.get('id');
  // A place chosen on the map filters the list to that place's box; without it the list is every place.
  const boxParam = params.get('bbox');
  const box = boxParam && boxParam.split(',').length === 4 && boxParam.split(',').every(v => Number.isFinite(Number(v))) ? boxParam : null;
  const listUrl = LIST + (box ? '&bbox=' + encodeURIComponent(box) : '');
  const selected = items.find(item => item.id === wanted) ?? (picked && picked.id === wanted ? picked : undefined) ?? items[0];
  const remaining = Math.max(0, Math.ceil((retryUntil - clock) / 1000));

  useEffect(() => {
    if (!retryUntil) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [retryUntil]);

  useEffect(() => {
    let stopped = false, loading = false, paused = false;
    let controller: AbortController | null = null;
    // What is on screen: the leads of the pages read so far, where the next page starts, and how many pages that was.
    let shown: SourceLead[] = [], ids = new Set<string>(), cursors = new Set<string>(), cursor: string | null = null, pages = 0;
    // `extend` reads the next page of the list. Otherwise the summary and the pages already on screen are read again.
    async function read(extend: boolean) {
      if (loading || paused || stopped || (extend && !cursor)) return;
      loading = true;
      setBusy(true);
      setFailed(false);
      controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
      try {
        // Reading on continues from what is shown; a refresh starts over and replaces it only when it is complete.
        const all = extend ? [...shown] : [], seen = new Set(extend ? ids : []), used = new Set(extend ? cursors : []);
        let after = extend ? cursor : null, count = extend ? pages : 0, summary: ReturnType<typeof parseLeadMap> | null = null;
        const add = (page: ReturnType<typeof parseLeadPage>) => {
          for (const lead of page.items) if (!seen.has(lead.id)) { seen.add(lead.id); all.push(lead); }
          after = page.nextCursor;
          if (after && used.has(after)) throw new Error('Incomplete source pagination');
          if (after) used.add(after);
          count++;
        };
        const next = async () => add(parseLeadPage(await publicApi(listUrl + (after ? '&cursor=' + encodeURIComponent(after) : ''), { signal })));
        if (extend) await next();
        else {
          const [places, first] = await Promise.all([publicApi('/source-leads/map', { signal }), publicApi(listUrl, { signal })]);
          summary = parseLeadMap(places);
          add(parseLeadPage(first));
          while (count < pages && after) {
            if (stopped) return;
            if (signal.aborted) throw signal.reason;
            await next();
          }
        }
        if (stopped) return;
        if (signal.aborted) throw signal.reason;
        {
          shown = all; ids = seen; cursors = used; cursor = after; pages = count;
          if (summary) setMap({ total: summary.total, points: summary.points });
          setItems(all.filter(lead => currentLead(lead)).filter(isLocatedLead));
          setMore(after !== null);
          setLoaded(true);
          setFailed(false);
          setRetryUntil(0);
        }
      } catch (error) {
        if (!stopped) {
          paused = true;
          shown = []; ids = new Set(); cursors = new Set(); cursor = null;
          setItems([]);
          setMap({ total: 0, points: [] });
          setMore(false);
          setLoaded(false);
          setFailed(true);
          setClock(Date.now());
          setRetryUntil(error instanceof ApiFailure && error.retryAfterMs > 0 ? Date.now() + error.retryAfterMs : 0);
        }
      } finally {
        loading = false;
        if (!stopped) setBusy(false);
      }
    }
    const foreground = () => { if (document.visibilityState === 'visible') void read(false); };
    readMore.current = () => void read(true);
    void read(false);
    const timer = setInterval(foreground, 30_000);
    document.addEventListener('visibilitychange', foreground);
    return () => { stopped = true; readMore.current = () => {}; controller?.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', foreground); };
  }, [retry, listUrl]);

  // Reaching the end of the list reads the next page; the button below does the same without scrolling.
  useEffect(() => {
    if (!more || !end.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) readMore.current(); }, { root: list.current, rootMargin: '160px' });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [more, items.length]);

  // A place on the map opens its first lead, which may be on a page of the list that has not been read.
  const listed = !wanted || items.some(item => item.id === wanted), known = picked?.id === wanted;
  useEffect(() => {
    if (!loaded || listed || known || !isUuid(wanted)) return;
    const controller = new AbortController();
    publicApi('/source-leads/' + wanted + '?presentation=1&photos=2&approximate=1', { signal: controller.signal }).then(value => {
      const lead = parseLead(value);
      if (!controller.signal.aborted && lead.id === wanted && currentLead(lead) && isLocatedLead(lead)) setPicked(lead);
    }).catch(() => { /* Not readable now: the first listed lead stays selected and nothing is claimed about this one. */ });
    return () => controller.abort();
  }, [loaded, listed, known, wanted]);

  const [focused, setFocused] = useState<string | null>(null);
  const clusterList = useRef<HTMLElement>(null);
  const clusterKey = params.get('cluster');
  useEffect(() => { if (clusterKey) clusterList.current?.scrollIntoView?.({ block: 'nearest' }); }, [clusterKey]);
  const points = map.points, choices = selected && !items.includes(selected) ? [selected, ...items] : items;
  const clusters = clusterMapPoints(points);
  const labels = placeCountLabels(clusters, cluster => text('{count}件', { count: cluster.count.toLocaleString() }));
  const openCluster = clusters.find(cluster => cluster.key === params.get('cluster') && cluster.items.length > 1);
  const chosenPlace = map.points.find(point => point.id === params.get('place'));
  const openPlace = (item: SourceMapPoint) => setParams({ id: item.id, place: item.id, bbox: [item.longitude - 0.0001, item.latitude - 0.0001, item.longitude + 0.0001, item.latitude + 0.0001].join(',') });
  const chooseLead = (id: string) => setParams(previous => { const next = new URLSearchParams(previous); next.set('id', id); return next; });
  const openClusterList = (cluster: MapCluster) => setParams(previous => { const next = new URLSearchParams(previous); next.set('cluster', cluster.key); return next; });
  return <main className="max-w-6xl mx-auto p-4 space-y-4">
    <h1 className="text-2xl font-bold">{text('附近二手商品地圖')}</h1>
    <p>{text('這些是別的網站上的商品，有沒有貨、在哪裡面交，請先問賣家。')}</p>
    <p role="status">{busy ? text('讀取中…') : loaded ? text('{count} 件商品，分布在 {points} 個地點', { count: map.total, points: points.length }) : text('商品還沒讀到。')}</p>
    {failed && <div role="alert"><p>{text('商品清單沒有讀完，已暫停自動更新；不代表沒有商品，請按下面的按鈕重新讀取。')}</p>
      {remaining > 0 && <p>{text('{seconds} 秒後可再試。', { seconds: remaining })}</p>}
      <button type="button" disabled={busy || remaining > 0} className="min-h-11 rounded-xl border px-4 disabled:opacity-50" onClick={() => setRetry(value => value + 1)}>{text('重新讀取商品')}</button>
    </div>}
    <div className="grid md:grid-cols-2 gap-4"><div>
      <div className="relative overflow-hidden border rounded" style={{ aspectRatio: `${MAP_VIEW.width}/${MAP_VIEW.height}` }} aria-label={text('台灣二手商品地圖')}>
        <svg viewBox={`${MAP_VIEW.x} ${MAP_VIEW.y} ${MAP_VIEW.width} ${MAP_VIEW.height}`} role="img" aria-label={text('OpenStreetMap 台灣地圖')} className="block h-full w-full" style={{ background: '#aad3df' }}>
          <title>{text('二手商品的大概位置')}</title>
          <defs>{(Object.keys(INSETS) as ('kinmen' | 'matsu')[]).map(region => <clipPath key={region} id={`inset-${region}`}>
            <rect x={INSETS[region].x} y={INSETS[region].y} width={INSETS[region].width} height={INSETS[region].height} rx="10" />
          </clipPath>)}</defs>
          {[212, 213, 214].flatMap(x => [108, 109, 110, 111].map(y =>
            <foreignObject key={`${x}-${y}`} id={`tile-8-${x}-${y}`} x={(x - 212) * 256} y={(y - 108) * 256} width="256" height="256">
              <img alt="" referrerPolicy="origin" src={`https://tile.openstreetmap.org/8/${x}/${y}.png`} width="256" height="256" />
            </foreignObject>))}
          {(Object.keys(INSETS) as ('kinmen' | 'matsu')[]).filter(region => clusters.some(cluster => cluster.region === region)).map(region => {
            const box = INSETS[region], centre = mapPoint(...box.centre), scale = 0.55, tileOrigin = region === 'kinmen' ? { x: 0, y: 512 } : { x: 256, y: 0 };
            return <g key={region}>
              <rect x={box.x} y={box.y} width={box.width} height={box.height} rx="10" fill="#aad3df" stroke="#fff" strokeWidth="3" />
              <g clipPath={`url(#inset-${region})`}>
                <foreignObject x={box.x + box.width / 2 - (centre.x - tileOrigin.x) * scale} y={box.y + box.height / 2 - (centre.y - tileOrigin.y) * scale} width={256 * scale} height={256 * scale}>
                  <img alt="" referrerPolicy="origin" src={`https://tile.openstreetmap.org/8/${region === 'kinmen' ? '212/110' : '213/108'}.png`} width={256 * scale} height={256 * scale} />
                </foreignObject>
              </g>
              <rect x={box.x} y={box.y} width={box.width} height={box.height} rx="10" fill="none" stroke="#fff" strokeWidth="3" />
              <text x={box.x + 14} y={box.y + 24} fontSize="19" fontWeight="700" fill="#111" stroke="#fff" strokeWidth="4" paintOrder="stroke">{text(region === 'kinmen' ? '金門' : '馬祖')}</text>
            </g>;
          })}
          {labels.map(({ cluster, text: label, x, y, width, height }) => {
            const single = cluster.items.length === 1, first = cluster.items[0];
            const activate = () => single ? openPlace(first) : openClusterList(cluster);
            return <g key={cluster.key} role="button" tabIndex={0} className="cursor-pointer focus:outline-none"
              aria-label={single ? first.publicPlaceName ?? undefined : text('{name}等{places}個地點，共{count}件', { name: first.publicPlaceName ?? '', places: cluster.items.length, count: cluster.count })}
              onClick={activate} onFocus={() => setFocused(cluster.key)} onBlur={() => setFocused(null)}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); } }}>
              <circle cx={cluster.x} cy={cluster.y} r="38" fill="transparent" />
              {focused === cluster.key && <circle cx={cluster.x} cy={cluster.y} r="24" fill="none" stroke="#111" strokeWidth="3" />}
              <circle cx={cluster.x} cy={cluster.y} r={single ? 13 : 17} fill="#2563eb" stroke="#fff" strokeWidth="3" />
              <rect x={x} y={y} width={width} height={height} rx="15" fill="#fff" stroke="#2563eb" strokeWidth="1.5" />
              <text x={x + width / 2} y={y + height / 2} fontSize="19" fontWeight="600" fill="#111" textAnchor="middle" dominantBaseline="central">{label}</text>
            </g>;
          })}
        </svg>
      </div>
      {openCluster && <section ref={clusterList} aria-label={text('選擇地點')} className="space-y-2 rounded-2xl border border-stone-200 bg-white p-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">{text('{places} 個地點，共 {count} 件', { places: openCluster.items.length, count: openCluster.count })}</h2>
          <button type="button" className="min-h-11 rounded-xl border px-4" onClick={() => setParams(previous => { const next = new URLSearchParams(previous); next.delete('cluster'); return next; })}>{text('關閉地點清單')}</button>
        </div>
        {openCluster.items.map(item => <button key={item.id} type="button" onClick={() => openPlace(item)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-stone-200 px-4 text-left">
          <span>{item.publicPlaceName}</span><span className="font-semibold">{text('{count}件', { count: item.count.toLocaleString() })}</span>
        </button>)}
      </section>}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors · ODbL</a>
      <p>{text('地圖上的點只是大概位置，不是取貨地點。')}</p>
    </div><div className="space-y-3">
      {box && <div className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-3">
        <span className="min-w-0">{chosenPlace ? text('{name}，共 {count} 件', { name: (chosenPlace.publicPlaceName ?? '').replace(/概略示意位置$/, ''), count: chosenPlace.count.toLocaleString() }) : text('只看選的地點')}</span>
        <button type="button" className="min-h-11 flex-none whitespace-nowrap rounded-xl border px-4" onClick={() => setParams(previous => { const next = new URLSearchParams(previous); next.delete('place'); next.delete('bbox'); return next; })}>{text('看全部地點')}</button>
      </div>}
      <div ref={list} className="max-h-80 overflow-auto space-y-2" aria-label={text('商品清單')}>{items.map(item => <button key={item.id} onClick={() => chooseLead(item.id)} aria-label={text('查看 {title}', { title: item.title })} className="flex w-full gap-3 rounded-2xl border border-stone-200 bg-white p-3 text-left">
        <ListingPhoto src={item.media?.[0]?.thumbnailUrl} alt={item.media?.[0]?.alt || item.title} />
        <span className="min-w-0 space-y-1"><span className="block text-xs text-stone-500">{text('外部來源 · 庫存待確認')}</span>
          <span className="block font-semibold text-stone-900">{item.title}</span><span className="block font-semibold text-blue-700">{sourceLeadPrice(item.publicFacts?.priceText, item.publicFacts?.currencyStatus)}</span>
          <span className="block text-sm text-stone-600">{item.county}{item.district} · {text(sourceLocationLabel(item))}</span>
        </span>
      </button>)}
        {more && <div ref={end}><button type="button" disabled={busy} className="min-h-11 w-full rounded-xl border px-4 disabled:opacity-50" onClick={() => readMore.current()}>
          {busy ? text('讀取更多商品中…') : text('載入更多商品（已顯示 {shown}／{total} 件）', { shown: items.length, total: chosenPlace?.count ?? map.total })}</button></div>}
      </div>
      <label>{text('選擇商品')} <select className="w-full border p-2" disabled={!selected} value={selected?.id ?? ''} onChange={event => chooseLead(event.target.value)}>
        {choices.map(item => <option key={item.id} value={item.id}>{item.title} — {item.publicPlaceName}</option>)}
      </select></label>
      {selected && <><article className="overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-sm">
        <ListingPhotoGallery key={selected.id} photos={selected.media ?? []} title={selected.title} completeness={selected.photoCompleteness} />
        <div className="space-y-4 p-5"><p className="text-sm text-stone-500">{text('外部來源 · 庫存與交易待確認')}</p>
          <h2 className="text-2xl font-bold text-stone-900">{selected.title}</h2><p className="text-2xl font-semibold text-blue-700">{sourceLeadPrice(selected.publicFacts?.priceText, selected.publicFacts?.currencyStatus)}</p>
          <p className="text-stone-600">{selected.county}{selected.district} · {text(sourceLocationLabel(selected))}{text('，非現貨所在地')}</p>
          <h3 className="font-semibold">{text('商品說明')}</h3><p className="whitespace-pre-wrap text-stone-700">{sourceDescription(selected.summary)}</p>
          <p className="text-sm text-stone-600">{selected.locationPrecision === 'COUNTY_ILLUSTRATION' ? selected.publicAddress : selected.publicPlaceName + '：' + selected.publicAddress}</p>
        </div>
      </article><p>{selected.publicFacts?.originalDateLabel}</p><p>{sourceLeadNotice(selected.publicFacts?.sourceAccessNotice ?? '')}</p>
        <a className="mr-4 inline-flex min-h-11 items-center underline" href={selected.canonicalUrl} target="_blank" rel="noreferrer">{text('查看原始來源')}</a>
        <button className="min-h-12 rounded-xl bg-blue-700 px-5 py-3 font-semibold text-white" onClick={() => navigate('/chat?source=' + selected.id)}>{text('聯絡賣家')}</button>
      </>}
    </div></div>
  </main>;
}
