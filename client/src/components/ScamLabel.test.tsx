import { render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

afterEach(() => localStorage.clear());
import ScamLabel from './ScamLabel';

const caseUrl = 'https://eclawbot.com/scam-records/#case/11111111-2222-4333-8444-555555555555';
it('shows red 疑似詐騙 linking to the case, with the detail hint on product pages', () => {
  localStorage.setItem('user-locale', 'zh-TW');
  const { rerender } = render(<ScamLabel url={caseUrl} />);
  const link = screen.getByRole('link', { name: '疑似詐騙警示，查看疑似詐騙紀錄' });
  expect(link).toHaveTextContent('疑似詐騙');
  expect(link).toHaveAttribute('href', caseUrl);
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveStyle({ color: '#c40000', fontWeight: '800' });
  rerender(<ScamLabel url={caseUrl} detail />);
  expect(screen.getByRole('link', { name: '疑似詐騙警示，查看疑似詐騙紀錄' })).toHaveTextContent('疑似詐騙（點看疑似詐騙紀錄）');
});
it('renders nothing for a missing or untrusted case URL', () => {
  for (const url of [null, undefined, 'http://eclawbot.com/scam-records/#case/x', 'https://eclawbot.com.example.invalid/scam-records/', 'https://eclawbot.com/other/', 'javascript:alert(1)']) {
    const { container, unmount } = render(<ScamLabel url={url} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
  }
});

it('shows Suspected scam in English locales', () => {
  localStorage.setItem('user-locale', 'en-US');
  render(<ScamLabel url={caseUrl} />);
  expect(screen.getByRole('link', { name: 'Suspected scam warning, view the suspected scam record' })).toHaveTextContent('Suspected scam');
});

it('keeps only the label unbroken so the detail hint can wrap on narrow phones', () => {
  // Regression: the whole English detail text was nowrap (~396px), overflowing 320–412px screens.
  for (const [locale, name, label, hint] of [
    ['en-US', 'Suspected scam warning, view the suspected scam record', 'Suspected scam', '(view suspected scam record)'],
    ['zh-TW', '疑似詐騙警示，查看疑似詐騙紀錄', '疑似詐騙', '（點看疑似詐騙紀錄）'],
  ] as const) {
    localStorage.setItem('user-locale', locale);
    const { unmount } = render(<ScamLabel url={caseUrl} detail />);
    const link = screen.getByRole('link', { name });
    expect(link.style.whiteSpace).not.toBe('nowrap');
    const labelEl = screen.getByText(label);
    expect(labelEl).toHaveStyle({ whiteSpace: 'nowrap' });
    expect(labelEl.textContent).toBe(label);
    const hintEl = screen.getByText(hint);
    expect(hintEl).not.toBe(labelEl);
    expect(labelEl.contains(hintEl)).toBe(false);
    expect((hintEl as HTMLElement).style.whiteSpace).not.toBe('nowrap');
    unmount();
  }
});
