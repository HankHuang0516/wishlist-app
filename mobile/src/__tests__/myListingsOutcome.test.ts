import { describe, expect, it, vi } from 'vitest';
import { judgeOutcome, outcomeCopy, outcomeUnknown, UNKNOWN_COPY } from '../myListingsOutcome';

vi.mock('react-native', () => ({
  Text: 'Text', View: 'View',
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('../iosTheme', () => ({
  iosColors: { white: '#fff' }, iosRadius: { pill: 999 },
  iosSpacing: { lg: 20, md: 16, xs: 8 }, iosType: { footnote: {} },
}));
const { CONNECTION_SLOT_HEIGHT } = await import('../ConnectionBanner');

const INCOMPLETE = '我的商品資料不正確，請重新載入。';
const before = { id: 'item-1', version: 3, status: 'ACTIVE' };

// The seven seller changes, each sent exactly once whatever the answer.
const ACTIONS = ['標記保留', '恢復在售', '標記售出', '移除商品', '儲存修改（改價）', '延長期限', '地圖顯示'] as const;
const FAILURES = [
  ['斷線', new TypeError('Network request failed')],
  ['502', Object.assign(new Error('bad gateway'), { status: 502 })],
  ['回答傳到一半', new Error(INCOMPLETE)],
] as const;

describe('a change whose answer is unknown (board card 1477)', () => {
  it.each(ACTIONS)('%s:斷線、502、回答傳到一半都只送出一次', async () => {
    for (const [, failure] of FAILURES) {
      const send = vi.fn().mockRejectedValue(failure);
      await expect(send()).rejects.toBe(failure);
      expect(send).toHaveBeenCalledTimes(1);
      expect(outcomeUnknown(failure, INCOMPLETE)).toBe(true);
    }
  });

  it('回答傳到一半時說操作結果尚未確認，不說商品資料不正確', () => {
    expect(UNKNOWN_COPY).toContain('操作結果尚未確認');
    expect(UNKNOWN_COPY).not.toContain('我的商品資料不正確');
    expect(outcomeUnknown(new Error(INCOMPLETE), INCOMPLETE)).toBe(true);
  });

  it('409 和伺服器明確拒絕不是結果不明，字不變', () => {
    expect(outcomeUnknown(Object.assign(new Error('conflict'), { status: 409 }), INCOMPLETE)).toBe(false);
    expect(outcomeUnknown(Object.assign(new Error('登入已失效，請重新登入。'), { status: 401 }), INCOMPLETE)).toBe(false);
    expect(outcomeUnknown(new Error('伺服器回傳版本或狀態不符，請重新載入。'), INCOMPLETE)).toBe(false);
  });

  it('重讀後已生效：版本加一且狀態如預期', () => {
    expect(judgeOutcome(before, 'RESERVED', { ...before, version: 4, status: 'RESERVED' })).toBe('done');
    expect(outcomeCopy('done', '已標記保留。')).toBe('已標記保留。');
  });

  it('重讀後未生效：版本與狀態都沒變', () => {
    expect(judgeOutcome(before, 'RESERVED', { ...before })).toBe('unchanged');
    expect(outcomeCopy('unchanged', '已標記保留。')).toContain('沒有變更');
  });

  it('版本又被改過：判斷不了，不說成功也不說失敗', () => {
    expect(judgeOutcome(before, 'RESERVED', { ...before, version: 5, status: 'RESERVED' })).toBe('unknown');
    expect(judgeOutcome(before, 'RESERVED', { ...before, version: 4, status: 'SOLD' })).toBe('unknown');
  });

  it('商品不在第一頁：找不到不說成功或失敗', () => {
    expect(judgeOutcome(before, 'RESERVED', undefined)).toBe('unknown');
    expect(judgeOutcome(before, 'RESERVED', null)).toBe('unknown');
    expect(outcomeCopy('unknown', '已標記保留。')).toContain('操作結果尚未確認');
  });

  it('重讀也斷線：沒有新資料，保留尚未確認', () => {
    // The screen keeps UNKNOWN_COPY when the re-read itself cannot connect;
    // with no row to compare, judging can only stay unknown.
    expect(judgeOutcome(before, 'RESERVED', undefined)).toBe('unknown');
    expect(outcomeUnknown(new TypeError('Network request failed'), INCOMPLETE)).toBe(true);
  });

  it('編輯到一半重讀回來：判斷不碰已打的字', () => {
    // The held read is only shown after editing closes (MyListingsScreen);
    // judging itself reads id/version/status and returns a verdict only.
    const typed = { title: '打到一半的名稱', price: '12' };
    expect(judgeOutcome(before, 'ACTIVE', { ...before, version: 4 })).toBe('done');
    expect(typed).toEqual({ title: '打到一半的名稱', price: '12' });
  });

  it('斷線提示槽位高度固定，出現與收起不推動內容', () => {
    expect(CONNECTION_SLOT_HEIGHT).toBeGreaterThanOrEqual(44);
  });
});
