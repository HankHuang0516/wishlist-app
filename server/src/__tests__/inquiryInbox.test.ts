import { inquiryActivityAt, inquiryInboxOrder } from '../lib/sourceLeadRules';

const at = (iso: string) => new Date(iso);
test('activity is the latest question, seller reply or send receipt, else the creation time', () => {
    expect(inquiryActivityAt({ createdAt: at('2026-12-01T00:00:00Z'), events: [], delivery: null }).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(inquiryActivityAt({ createdAt: at('2026-12-01T00:00:00Z'), delivery: { receipt: { sentAt: '2026-12-01T03:00:00Z' } },
        events: [{ action: 'ASK', at: '2026-12-01T01:00:00Z' }, { action: 'SELLER_REPLY', at: '2026-12-02T05:00:00Z' }, { action: 'ASK', at: 'not a time' }, null] }).toISOString())
        .toBe('2026-12-02T05:00:00.000Z');
    expect(inquiryActivityAt({ createdAt: at('2026-12-01T00:00:00Z'), events: 'bad', delivery: { receipt: { sentAt: '2026-12-01T03:00:00Z' } } }).toISOString()).toBe('2026-12-01T03:00:00.000Z');
});
test('the inbox is newest activity first, ties by id, whatever the id order', () => {
    const rows = [
        { id: 'a', createdAt: at('2026-12-01T00:00:00Z'), events: [{ action: 'SELLER_REPLY', at: '2026-12-03T00:00:00Z' }], delivery: null },
        { id: 'b', createdAt: at('2026-12-02T00:00:00Z'), events: [], delivery: null },
        { id: 'd', createdAt: at('2026-11-30T00:00:00Z'), events: [], delivery: null },
        { id: 'c', createdAt: at('2026-12-02T00:00:00Z'), events: [], delivery: null },
    ];
    expect(inquiryInboxOrder(rows).map(r => r.id)).toEqual(['a', 'b', 'c', 'd']);
});
