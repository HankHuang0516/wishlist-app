import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// 2.0.27 walk on an Android emulator (12/5): inside a scrolling screen the place map only moved sideways; vertical drags
// scrolled the screen. MapLibre's Android view asks its parent not to take the gesture only when dragPan was passed
// (MLRNMapView.onTouchEvent checks scrollEnabled == true, which stays null when the prop is left out).
describe('place map inside a scrolling screen', () => {
  it('passes dragPan so the map keeps vertical drags on Android', () => {
    const picker = readFileSync(join(__dirname, '..', 'ListingLocationPicker.tsx'), 'utf8');
    const map = picker.slice(picker.indexOf('<NativeMap'), picker.indexOf('>', picker.indexOf('<NativeMap')));
    expect(map).toMatch(/\sdragPan(\s|=\{true\})/);
  });
  it('MapLibre still only keeps the gesture when the prop was set', () => {
    const native = readFileSync(join(__dirname, '..', '..', 'node_modules/@maplibre/maplibre-react-native/android/src/main/java/org/maplibre/reactnative/components/mapview/MLRNMapView.kt'), 'utf8');
    expect(native).toContain('private var scrollEnabled: Boolean? = null');
    expect(native).toMatch(/if \(result && scrollEnabled == true\) \{\s*requestDisallowInterceptTouchEvent\(true\)/);
  });
});
