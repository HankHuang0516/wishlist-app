import {
  TRANSFER_RESERVATION_TTL_MS,
  NOT_SENT_PROOF_MAX_AGE_MS,
  reservationExpiresAt,
  reservationExpired,
  parseNotSentProof,
  cancelledTextUnsendableSince,
  transferExpiredFlag,
  deliveryReviewRequired,
  supersededReservation,
} from '../lib/transferReservation';

const now = new Date('2026-12-31T00:00:00.000Z');
const oldId = '11111111-1111-4111-8111-111111111111';
const since = new Date(now.getTime() - 5 * 60000).toISOString();
const proof = (over: any = {}) => ({
  reservationId: oldId,
  checkedAt: new Date(now.getTime() - 60000).toISOString(),
  checkedAs: 'synthetic-page',
  result: 'NOT_FOUND',
  ...over,
});

describe('transfer reservation TTL (board 1449)', () => {
  test('TTL is a named 30 minutes; minute 29 still valid, past 30 expired', () => {
    expect(TRANSFER_RESERVATION_TTL_MS).toBe(30 * 60 * 1000);
    const expiresAt = reservationExpiresAt(now);
    expect(Date.parse(expiresAt) - now.getTime()).toBe(TRANSFER_RESERVATION_TTL_MS);
    const reservation = { id: oldId, preparedAt: now.toISOString(), expiresAt };
    expect(reservationExpired(reservation, new Date(now.getTime() + 29 * 60000))).toBe(false);
    expect(reservationExpired(reservation, new Date(now.getTime() + 30 * 60000 + 1))).toBe(true);
    // Old rows without a parseable expiry are treated as expired, never as sendable forever.
    expect(reservationExpired({ id: oldId }, now)).toBe(true);
    expect(reservationExpired(null, now)).toBe(false);
  });

  test('not-sent proof needs old reservation id, fresh check time, identity and NOT_FOUND result', () => {
    expect(NOT_SENT_PROOF_MAX_AGE_MS).toBe(10 * 60 * 1000);
    expect(parseNotSentProof(proof(), oldId, since, now)).toMatchObject({ reservationId: oldId, result: 'NOT_FOUND' });
    expect(() => parseNotSentProof(undefined, oldId, since, now)).toThrow('REPREPARE_PROOF_REQUIRED');
    expect(() => parseNotSentProof(proof({ reservationId: undefined }), oldId, since, now)).toThrow('REPREPARE_PROOF_REQUIRED');
    expect(() => parseNotSentProof(proof({ checkedAs: '' }), oldId, since, now)).toThrow('REPREPARE_PROOF_REQUIRED');
    expect(() => parseNotSentProof(proof({ result: 'FOUND' }), oldId, since, now)).toThrow('REPREPARE_PROOF_REQUIRED');
    expect(() => parseNotSentProof(proof({ extra: 1 }), oldId, since, now)).toThrow('REPREPARE_PROOF_REQUIRED');
    expect(() => parseNotSentProof(proof({ reservationId: '22222222-2222-4222-8222-222222222222' }), oldId, since, now))
      .toThrow('REPREPARE_PROOF_RESERVATION_MISMATCH');
    expect(() => parseNotSentProof(proof({ checkedAt: new Date(now.getTime() - 11 * 60000).toISOString() }), oldId, since, now))
      .toThrow('REPREPARE_PROOF_STALE');
    expect(() => parseNotSentProof(proof({ checkedAt: new Date(now.getTime() + 60000).toISOString() }), oldId, since, now))
      .toThrow('REPREPARE_PROOF_STALE');
  });

  test('the post must be checked after the old text stopped being sendable, or it could go out twice', () => {
    const at = (ms: number) => proof({ checkedAt: new Date(Date.parse(since) + ms).toISOString() });
    for (const ms of [-60000, -1, 0]) expect(() => parseNotSentProof(at(ms), oldId, since, now)).toThrow('REPREPARE_PROOF_TOO_EARLY');
    expect(parseNotSentProof(at(1), oldId, since, now)).toMatchObject({ result: 'NOT_FOUND' });
    // Old or damaged rows without a readable moment keep the previous rule instead of locking the room.
    for (const missing of [undefined, null, 'junk']) expect(parseNotSentProof(proof(), oldId, missing, now)).toMatchObject({ result: 'NOT_FOUND' });
  });

  test('after a cancel the text stays sendable until it expires: the later moment counts', () => {
    const early = '2026-12-31T00:00:00.000Z', late = '2026-12-31T00:20:00.000Z';
    expect(cancelledTextUnsendableSince({ cancelRequestedAt: early, reservation: { expiresAt: late } })).toBe(late);
    expect(cancelledTextUnsendableSince({ cancelRequestedAt: late, reservation: { expiresAt: early } })).toBe(late);
    expect(cancelledTextUnsendableSince({ cancelRequestedAt: early, reservation: {} })).toBe(early);
    expect(cancelledTextUnsendableSince({})).toBeUndefined();
  });

  test('admin flag only for an expired, unsent reservation', () => {
    const expired = { reservation: { id: oldId, expiresAt: new Date(now.getTime() - 1000).toISOString() } };
    expect(transferExpiredFlag('TRANSFER_RESERVED', expired, now)).toBe(true);
    expect(transferExpiredFlag('TRANSFER_RESERVED', { ...expired, receipt: {} }, now)).toBe(false);
    expect(transferExpiredFlag('DELIVERED', expired, now)).toBe(false);
    expect(transferExpiredFlag('TRANSFER_RESERVED', { reservation: { id: oldId, expiresAt: new Date(now.getTime() + 60000).toISOString() } }, now)).toBe(false);
    expect(transferExpiredFlag('TRANSFER_RESERVED', null, now)).toBe(false);
  });

  test('only-late delivery counts as delivered; cancel/content/route changes or late-after-reprepare need review', () => {
    const base = { afterCancel: false, contextChanged: false, outsideWindow: true, reprepared: false };
    expect(deliveryReviewRequired(base)).toBe(false);
    expect(deliveryReviewRequired({ ...base, afterCancel: true })).toBe(true);
    expect(deliveryReviewRequired({ ...base, contextChanged: true })).toBe(true);
    expect(deliveryReviewRequired({ ...base, reprepared: true })).toBe(true);
    expect(deliveryReviewRequired({ ...base, outsideWindow: false, reprepared: true })).toBe(false);
  });

  test('superseded reservations are found in history, old rows without history read as none', () => {
    const delivery = { reservationHistory: [{ reservation: { id: oldId }, proof: proof() }] };
    expect(supersededReservation(delivery, oldId)?.id).toBe(oldId);
    expect(supersededReservation(delivery, '22222222-2222-4222-8222-222222222222')).toBeNull();
    expect(supersededReservation({}, oldId)).toBeNull();
    expect(supersededReservation(null, oldId)).toBeNull();
    expect(supersededReservation({ reservationHistory: 'junk' }, oldId)).toBeNull();
  });
});
