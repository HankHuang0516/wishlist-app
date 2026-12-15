import { render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

afterEach(() => localStorage.clear());
import ScamLabel from './ScamLabel';

const caseUrl = 'https://eclawbot.com/scam-records/#case/f2ae8119-7119-41fc-8ebc-fddee5f2cbef';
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
