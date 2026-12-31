// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

// The real banner drawn with plain page elements, keeping its style and pointerEvents readable.
vi.mock('react-native', async () => {
  const { createElement: h } = await import('react');
  const box = ({ children, pointerEvents, style }: any) =>
    h('div', { 'data-pointer-events': pointerEvents, 'data-style': style ? JSON.stringify(style) : undefined }, children);
  return { View: box, Text: box, StyleSheet: { create: (s: unknown) => s } };
});
const { ConnectionBanner } = await import('../ConnectionBanner');

afterEach(cleanup);

it('沒有斷線時不渲染任何東西，畫面沒有提示空位', () => {
  const { container } = render(<ConnectionBanner text="" />);
  expect(container.firstChild).toBeNull();
  expect(container.innerHTML).toBe('');
});

it('斷線時浮在畫面最下面，不佔版面、不擋點擊', () => {
  render(<ConnectionBanner text="連線不穩，正在重新連線" />);
  const notice = screen.getByText('連線不穩，正在重新連線');
  const wrap = notice.parentElement!;
  expect(wrap.getAttribute('data-pointer-events')).toBe('none');
  const style = wrap.getAttribute('data-style') || '';
  expect(style).toContain('"position":"absolute"');
  expect(style).toContain('"bottom":16');
  expect(style).not.toContain('"height"');
});
