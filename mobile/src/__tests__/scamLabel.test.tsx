import React, { type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

const openURL = vi.fn(async (_url: string) => true);
vi.mock('react-native', () => ({
  Linking: { openURL: (url: string) => openURL(url) },
  Pressable: 'Pressable', Text: 'Text',
  StyleSheet: { create: (styles: unknown) => styles },
}));
const { ScamLabel } = await import('../ScamLabel');
const { validatedScamCaseUrl } = await import('../scamCase');

const caseUrl = 'https://eclawbot.com/scam-records/#case/11111111-2222-4333-8444-555555555555';

describe('scam case link validation', () => {
  it('keeps only the public scam-records page, with or without a case anchor', () => {
    expect(validatedScamCaseUrl(caseUrl)).toBe(caseUrl);
    expect(validatedScamCaseUrl('https://eclawbot.com/scam-records/')).toBe('https://eclawbot.com/scam-records/');
    expect(validatedScamCaseUrl(null)).toBeNull();
    expect(validatedScamCaseUrl(undefined)).toBeNull();
  });
  it('rejects lookalike hosts, plain http and smuggled destinations', () => {
    for (const url of ['http://eclawbot.com/scam-records/', 'https://eclawbot.com.evil.example/scam-records/',
      'https://eclawbot.com/other/', 'https://eclawbot.com/scam-records/?next=https://evil.example',
      'https://user@eclawbot.com/scam-records/', 'javascript:alert(1)', 42])
      expect(() => validatedScamCaseUrl(url)).toThrow();
  });
});

describe('ScamLabel', () => {
  it('shows red 疑似詐騙 as a link that opens the case record', async () => {
    const element = ScamLabel({ url: caseUrl }) as ReactElement<Record<string, any>>;
    expect(element.type).toBe('Pressable');
    expect(element.props.accessibilityRole).toBe('link');
    expect(element.props.accessibilityLabel).toBe('疑似詐騙警示，查看疑似詐騙紀錄');
    const text = element.props.children as ReactElement<Record<string, any>>;
    expect(text.props.children).toBe('疑似詐騙');
    expect(text.props.style[0].color).toBe('#c40000');
    element.props.onPress();
    expect(openURL).toHaveBeenCalledWith(caseUrl);
  });
  it('uses the longer wording on detail pages and renders nothing without a valid case', () => {
    const detail = ScamLabel({ url: caseUrl, detail: true }) as ReactElement<Record<string, any>>;
    expect((detail.props.children as ReactElement<Record<string, any>>).props.children).toBe('疑似詐騙（點看疑似詐騙紀錄）');
    expect(ScamLabel({ url: null })).toBeNull();
    expect(ScamLabel({})).toBeNull();
    expect(ScamLabel({ url: 'https://evil.example/scam-records/' })).toBeNull();
  });
});
