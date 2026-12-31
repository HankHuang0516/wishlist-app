import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { sourceContactCanCompose, sourceContactNoticeKey, sourceContactText } from '../sourceContactCopy';

// Board 1459: waiting / expired / re-prepared all arrive as TRANSFER_RESERVED with no input box.
describe('board 1459 waiting-reply wording', () => {
  it('uses the exact settled text and never says expired', () => {
    const room = { state: 'TRANSFER_RESERVED', available: true, delivered: false };
    expect(sourceContactNoticeKey(room)).toBe('waitingReply');
    expect(sourceContactCanCompose(room)).toBe(false);
    expect(sourceContactText('waitingReply')).toBe('已收到你的問題，正在幫你問賣家。不用重送；賣家回覆後會顯示在這裡，但賣家不一定會回。');
    expect(sourceContactText('waitingReplyShort')).toBe('已收到，正在幫你問賣家');
    expect(sourceContactText('waitingReply')).not.toContain('過期');
    const copy = readFileSync(require.resolve('../sourceContactCopy.ts'), 'utf8');
    expect(copy).toContain("We\\'ve got your question and are asking the seller for you. No need to send it again. If the seller replies, it will show here, but replies aren\\'t guaranteed.");
    expect(copy).toContain('Received. Asking the seller for you.');
  });
  it('never asks for a question in any state without an input box, and keeps delivered wording', () => {
    const states = ['INQUIRY', 'WAITING_ROUTE', 'TRANSFER_RESERVED', 'CANCEL_REQUESTED', 'CANCELLED', 'DELIVERED', 'DELIVERY_REQUIRES_REVIEW'];
    for (const state of states) for (const available of [true, false]) for (const delivered of [true, false]) for (const editing of [true, false]) {
      const room = { state, available, delivered };
      if (!sourceContactCanCompose(room, editing))
        expect(sourceContactText(sourceContactNoticeKey(room)), `${state}/${available}/${delivered}/${editing}`).not.toContain('請輸入');
    }
    expect(sourceContactText(sourceContactNoticeKey({ state: 'DELIVERED', available: true, delivered: true })))
      .toBe('已記錄代轉回執，等待原賣家回覆；不是成交。');
    expect(sourceContactText(sourceContactNoticeKey({ state: 'INQUIRY', available: true, delivered: false })))
      .toContain('請輸入商品問題');
  });
});
