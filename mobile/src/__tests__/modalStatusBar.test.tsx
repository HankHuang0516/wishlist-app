import React, { type ReactElement, type ReactNode } from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { AppModal } from '../AppModal';
import { SafeAreaModal } from '../SafeAreaModal';

// Inspect element trees without loading native modules in Node.
vi.mock('react-native', () => ({ Modal: 'Modal' }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: 'SafeAreaProvider', SafeAreaView: 'SafeAreaView' }));
const { setStatusBarStyle } = vi.hoisted(() => ({ setStatusBarStyle: vi.fn() }));
vi.mock('expo-status-bar', () => ({ StatusBar: 'StatusBar', setStatusBarStyle: (...args: unknown[]) => setStatusBarStyle(...args) }));

type Element = ReactElement<Record<string, any>>;
function elements(node: ReactNode): Element[] {
  return React.Children.toArray(node).flatMap(child => React.isValidElement(child)
    ? [child as Element, ...elements((child as Element).props.children)] : []);
}
function Child() { return <></>; }

describe('full-screen modal status bar', () => {
  it('re-applies dark status-bar icons inside the AppModal window', () => {
    const modal = AppModal({ visible: true, animationType: 'slide', children: <Child /> }) as Element;
    expect(modal.type).toBe('Modal');
    const bars = elements(modal.props.children).filter(node => node.type === 'StatusBar');
    expect(bars).toHaveLength(1);
    expect(bars[0].props.style).toBe('dark');
  });

  it('re-applies dark status-bar icons inside the SafeAreaModal window', () => {
    const modal = SafeAreaModal({ visible: true, animationType: 'slide', children: <Child /> }) as Element;
    expect(modal.type).toBe('Modal');
    expect(modal.props.presentationStyle).toBe('fullScreen');
    const bars = elements(modal.props.children).filter(node => node.type === 'StatusBar');
    expect(bars).toHaveLength(1);
    expect(bars[0].props.style).toBe('dark');
  });

  it.each([
    ['AppModal', AppModal],
    ['SafeAreaModal', SafeAreaModal],
  ] as const)('re-applies dark icons after %s is shown and still runs the caller onShow', (_name, Wrapper) => {
    // Mount-time styling can reach Android before the modal window is
    // registered, so showing the window must set it again. Removing the
    // onShow re-apply (the previous head) fails this test.
    setStatusBarStyle.mockClear();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    const callerOnShow = vi.fn();
    const modal = Wrapper({ visible: true, animationType: 'slide', onShow: callerOnShow, children: <Child /> }) as Element;
    expect(setStatusBarStyle).not.toHaveBeenCalled();
    modal.props.onShow({} as never);
    expect(setStatusBarStyle).toHaveBeenCalledWith('dark');
    expect(callerOnShow).toHaveBeenCalledTimes(1);
    setStatusBarStyle.mockClear();
    frames.forEach(cb => cb(0));
    expect(setStatusBarStyle).toHaveBeenCalledWith('dark');
    vi.unstubAllGlobals();
  });

  it('leaves no full-screen page on a bare Modal without the shared status bar', () => {
    // The only files allowed to render Modal directly are the two shared
    // full-screen wrappers above and the translucent wish chooser, which
    // floats over a page whose status bar is already correct. A new
    // full-screen Modal anywhere else fails here until it uses AppModal or
    // SafeAreaModal.
    const allowed = new Set(['AppModal.tsx', 'SafeAreaModal.tsx', 'NativeProductWishes.tsx']);
    const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
    const files = ['../../App.tsx', ...readdirSync(new URL('../', import.meta.url))
      .filter(file => /\.tsx?$/.test(file)).map(file => '../' + file)];
    const bare = files.filter(file => !allowed.has(file.split('/').pop()!)
      && /<Modal[\s>]/.test(read(file)));
    expect(bare).toEqual([]);
    // The translucent sheet stays translucent and untouched.
    expect(read('../NativeProductWishes.tsx')).toContain('<Modal transparent presentationStyle="overFullScreen"');
  });
});
