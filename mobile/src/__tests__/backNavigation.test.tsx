// @vitest-environment jsdom
import React, { useState } from 'react';
import { readFileSync } from 'node:fs';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// 返回是回到上一步 (Hank 2026-12-03): one Android back listener; the newest step of the tab on screen closes first.
const listeners: Array<() => boolean> = [];
vi.mock('react-native', () => ({ BackHandler: { addEventListener: (_: string, run: () => boolean) => { listeners.push(run); return { remove: () => { listeners.splice(listeners.indexOf(run), 1); } }; } } }));
const { BackLayers, BackScope, topLayer, useBackLayer } = await import('../backLayers');
const pressBack = () => { let handled = false; act(() => { handled = listeners[listeners.length - 1]!(); }); return handled; };
afterEach(() => { cleanup(); listeners.length = 0; });

function Step({ name, log }: { name: string; log: string[] }) {
  const [open, setOpen] = useState(true);
  useBackLayer(open, () => { log.push(name); setOpen(false); });
  return <span>{open ? name : ''}</span>;
}

describe('Android back layers', () => {
  it('picks the newest layer of the tab on screen or of the whole App', () => {
    const layers = [{ scope: '探索', id: 1 }, { scope: 'app', id: 2 }, { scope: '願望', id: 3 }];
    expect(topLayer(layers, '探索')?.id).toBe(2);
    expect(topLayer(layers, '願望')?.id).toBe(3);
    expect(topLayer([{ scope: '願望', id: 3 }], '探索')).toBeUndefined();
  });
  it('closes the newest open step of the tab on screen, one per press, then falls back (previous tab), then leaves', () => {
    const log: string[] = [], fallback = vi.fn(() => log.length < 9 && log.push('previous tab') > 0);
    render(<BackLayers scope="探索" fallback={fallback}>
      <BackScope name="探索"><Step name="map" log={log} /><Step name="sheet" log={log} /></BackScope>
      <BackScope name="願望"><Step name="hidden wish list" log={log} /></BackScope>
    </BackLayers>);
    expect(listeners).toHaveLength(1);
    expect(pressBack()).toBe(true); expect(pressBack()).toBe(true);
    expect(log).toEqual(['sheet', 'map']);
    expect(pressBack()).toBe(true); expect(log).toEqual(['sheet', 'map', 'previous tab']);
    expect(log).not.toContain('hidden wish list');
  });
});

const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
describe('the App returns to the previous step', () => {
  const app = read('../App.tsx');
  it('opens chat and 代問 rooms over the current screen instead of switching to 社交', () => {
    expect(app).not.toMatch(/setTab\('社交'\)/);
    expect(app).toMatch(/onOpenChat=\{openRoom\} onOpenSourceChat=\{openSourceChat\}/);
    expect(app).toMatch(/<ChatRoom key=\{activeRoom\}[^\n]*onOpenRoom=\{openRoomFromRoom\} onClose=\{closeRoom\}/);
    expect(app).toMatch(/<SourceChatModal [^\n]*onClose=\{closeSourceChat\}/);
    // A closed room goes back to the room it was opened from, else the opener puts back what it closed.
    expect(app).toMatch(/const previous = roomTrail\.current\.pop\(\); if \(previous\)/);
    expect(app).toMatch(/const restore = chatRestore\.current; chatRestore\.current = null; restore\?\.\(\)/);
  });
  it('keeps opened tabs mounted, remembers every tab change and sends Android back to the previous tab', () => {
    expect(app).toMatch(/<BackLayers scope=\{tab\} fallback=\{backTab\}>/);
    expect(app).toMatch(/onPress=\{\(\) => \{ goTab\(item\); \}\}/);
    expect(app).toMatch(/visitedTabs\.includes\(name\) \|\| tab === name/);
    expect(app).toMatch(/hiddenPane: \{ display: 'none' \}/);
    expect(app).not.toMatch(/tab === '首頁' \? <WishHome/);
  });
  it('sends 探索 opened from another tab (a product, a wish, a gift notice) back there', () => {
    expect(app).toMatch(/onOpenProduct=\{product => \{ exploreFrom\(\);/);
    expect(app).toMatch(/onExplore=\{wishId => \{ exploreFrom\(\);/);
    expect(app).toMatch(/exploreReturn\.current=goTab\('探索'/);
    expect(app).toMatch(/onReturn=\{returnFromExplore\}/);
  });
  it('returns a cancelled account deletion to 帳號安全 and 進階模式 to 連續拍照刊登', () => {
    expect(app).toMatch(/if \(backToSecurity\) \{ setTab\('我的'\);/);
    expect(read('AccountDeletionScreen.tsx')).toMatch(/else onExit\(true\);/);
    expect(app).toMatch(/setComposing\(back \? 'batch' : null\)/);
  });
});

describe('screens go back one step, never further', () => {
  it('探索: 賣場 product back to 賣場, report back to its product, chat back to the product', () => {
    const explore = read('ExploreScreen.tsx');
    expect(explore).toMatch(/onOpenListing=\{item=>\{detailTrail\.current=\[\.\.\.detailTrail\.current,\{detail,sellerId\}\]/);
    expect(explore).toMatch(/const from = reportFrom\.current; reportFrom\.current = null;[^\n]*if \(from\) setDetail\(from\)/);
    expect(explore).toMatch(/const restore=\(\)=>\{if\(!mounted\.current\)return;detailTrail\.current=back\.trail;setDetail\(back\.detail\);setSellerId\(back\.sellerId\);\}/);
    expect(explore).toMatch(/else closeDetail\(\); \}\}>/);
  });
  it('代問 back reopens the source details it was started from', () => {
    expect(read('SourceLeadExplorer.tsx')).toMatch(/reopen=\(\)=>\{if\(alive\.current\)void openHere\(id\);\}/);
  });
  it('rooms close first and reopen what they came from (iOS shows one modal at a time)', () => {
    const chat = read('ChatScreen.tsx');
    expect(chat).toMatch(/visible=\{!nextRoom&&!leaving\}/);
    expect(chat).toMatch(/else if\(leaving\)onClose\(\);/);
    expect(chat).toMatch(/onOpenChat=\{\(id,from\)=>\{const back=\{sellerId,listing:from\?\?null\}/);
    expect(read('SellerStorefront.tsx')).toMatch(/onOpenChat\(room\.id,selected\)/);
  });
  it('Modal sub-pages step back on Android back', () => {
    expect(read('NativeDiscovery.tsx')).toMatch(/onRequestClose=\{\(\)=>setSheet\(sheet==='category'\?'filters':null\)\}/);
    expect(read('NativeDiscovery.tsx')).toMatch(/useBackLayer\(mapMode,\(\)=>switchMap\(false\)\)/);
    // An opened stack on the map collapses first; the map itself closes with the next back.
    expect(read('NativeDiscoveryMap.tsx')).toMatch(/useBackLayer\(!!active&&!closing,\(\)=>collapse\(\)\)/);
    expect(read('WishScreen.tsx')).toMatch(/useBackLayer\(!!selected, backToLists\)/);
    expect(read('AccountSecurityScreen.tsx')).toMatch(/if\(securityAction\)\{setSecurityAction\(null\)/);
    expect(read('NativeBilling.tsx')).toMatch(/if \(checkoutBack\.current\) checkoutBack\.current\(\)/);
    expect(read('ListingComposer.tsx')).toMatch(/if \(step > 0 && !pending && !busyRef\.current\) \{ setStep\(n => n - 1\); return; \}/);
    expect(read('ListingBatchComposer.tsx')).toMatch(/if \(expiryPicker\) \{ setExpiryPicker\(false\); return; \}/);
    expect(read('MyListingsScreen.tsx')).toMatch(/editing\?leaveEditor\(\(\)=>setEditing\(null\)\):expiryId\?setExpiryId\(null\)/);
    expect(read('GuestExploreScreen.tsx')).toMatch(/function back\(\) \{ if \(storefront\)/);
  });
});
