import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// 2.0.27 walk on an Android emulator (12/5): inside a scrolling screen the place map only moved sideways, because the
// screen took every vertical drag. The picker reports a finger on the map (onMapTouch) and each screen that holds it must
// stop scrolling meanwhile. This guards every screen that renders the picker, including ones added later.
const src = join(__dirname, '..');
const screens = readdirSync(src).filter(f => f.endsWith('.tsx')).map(f => ({ f, s: readFileSync(join(src, f), 'utf8') }))
  .filter(({ s }) => s.includes('<ListingLocationPicker'));

describe('place map inside a scrolling screen', () => {
  it('is used by the listing screens', () => {
    expect(screens.map(x => x.f).sort()).toEqual(['ListingBatchComposer.tsx', 'ListingComposer.tsx', 'MyListingsScreen.tsx']);
  });
  for (const { f, s } of screens) it(`${f} stops scrolling while a finger is on the map`, () => {
    const tag = s.slice(s.indexOf('<ListingLocationPicker'), s.indexOf('/>', s.indexOf('<ListingLocationPicker')));
    expect(tag).toContain('onMapTouch={setMapTouch}');
    const containers = [...s.matchAll(/<(ScrollView|FlatList)\b/g)].map(m => s.slice(m.index!, m.index! + 400));
    expect(containers.some(c => c.includes('scrollEnabled={!mapTouch}'))).toBe(true);
  });
  it('the picker reports touches on its map', () => {
    const picker = readFileSync(join(src, 'ListingLocationPicker.tsx'), 'utf8');
    for (const handler of ['onTouchStart={() => onMapTouch?.(true)}', 'onTouchEnd={() => onMapTouch?.(false)}', 'onTouchCancel={() => onMapTouch?.(false)}'])
      expect(picker).toContain(handler);
  });
});
