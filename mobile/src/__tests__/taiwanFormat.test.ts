import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chineseTime, groupedNumber, taiwanDay } from '../../shared/taiwanFormat';
import { sourceLeadCutoff } from '../sourceLeadData';
import { taiwanDate } from '../listingForm';

const T = { timeZone: 'Asia/Taipei' }, short = { hour: '2-digit', minute: '2-digit' } as const;
const old: [Parameters<typeof chineseTime>[1], (d: Date) => string][] = [
  ['full', d => d.toLocaleString('zh-TW', T)], ['full24', d => d.toLocaleString('zh-TW', { ...T, hour12: false })],
  ['date', d => d.toLocaleDateString('zh-TW', T)], ['yearMonth', d => d.toLocaleDateString('zh-TW', { ...T, year: 'numeric', month: 'long' })],
  ['monthDayWeekday', d => d.toLocaleDateString('zh-TW', { ...T, month: 'long', day: 'numeric', weekday: 'long' })],
  ['time', d => d.toLocaleTimeString('zh-TW', { ...T, ...short })], ['time24', d => d.toLocaleTimeString('zh-TW', { ...T, ...short, hour12: false })],
  ['monthDayTime', d => d.toLocaleString('zh-TW', { ...T, month: 'numeric', day: 'numeric', ...short })],
];
// Some versions put a narrow space that looks the same between the day and the time.
const plain = (text: string) => text.replace(/\s/g, ' ');
// Midnight, noon, both sides of a day, a month and a year in Taiwan.
const days = ['2026-01-05T05:07:09Z', '2026-12-31T15:59:59Z', '2026-12-31T16:00:00Z', '2026-02-28T04:00:00Z', '2028-02-29T03:59:00Z', '2026-07-04T23:30:01Z'].map(d => new Date(d));
afterEach(() => vi.restoreAllMocks());

describe('the App’s own Chinese dates and numbers', () => {
  it.each(old)('%s reads the same as before on a Chinese phone', (style, before) => { for (const d of days) expect(chineseTime(d, style)).toBe(plain(before(d))); });
  it('can follow the phone’s time zone, never its language', () => { for (const d of days) expect(chineseTime(d, 'full', 'phone')).toBe(plain(d.toLocaleString('zh-TW'))); });
  it('says nothing for a date that is not one', () => expect(chineseTime('?', 'date')).toBe(''));
  it.each([0, 5, 999, 1000, 12345.5, 1234567.891, 0.05, -1200, 100000000])('groups %d as before', n => {
    expect(groupedNumber(n)).toBe(n.toLocaleString('zh-TW')); expect(groupedNumber(n, 2)).toBe(n.toLocaleString('zh-TW', { maximumFractionDigits: 2 }));
  });
  it('knows the day in Taiwan', () => { expect(taiwanDay(new Date('2026-12-31T16:00:00Z'))).toEqual([2027, 1, 1]); expect(taiwanDate(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01'); });
  it('gives the same answers when the phone is in another language', () => {
    const cutoff = sourceLeadCutoff(+days[0]), real = Intl.DateTimeFormat;
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (_: unknown, o?: Intl.DateTimeFormatOptions) { return new real('de', o); } as never);
    expect(sourceLeadCutoff(+days[0])).toBe(cutoff); expect(Number.isFinite(cutoff)).toBe(true);
  });
  it('is the only way the App writes them', () => {
    const files = ['src', 'shared'].flatMap(dir => readdirSync(dir).filter(f => /\.tsx?$/.test(f) && f !== 'taiwanFormat.ts').map(f => dir + '/' + f));
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter(f => /\.toLocale(Date|Time)?String\(|Intl\.(DateTime|Number)Format/.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});
