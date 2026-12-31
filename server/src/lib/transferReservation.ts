// 真買家代問保留期限 (board 1449): the prepared comment text stays sendable for 30 minutes
// (was 2, too short to pass through the board). Lengthening the window is only safe with the
// guards in sourceLeadRoutes.ts: preflight rechecks consent/route/lead right before the send,
// an expired reservation may be re-prepared only with fresh proof the original post carries
// none of our comments, and a superseded reservation can never be registered as delivered.
import { LeadError } from './sourceLeadPrimitives';

export const TRANSFER_RESERVATION_TTL_MS = 30 * 60 * 1000;
/** A "checked the original post, our comment is not there" proof must be this fresh. */
export const NOT_SENT_PROOF_MAX_AGE_MS = 10 * 60 * 1000;

export type NotSentProof = {
  reservationId: string;
  checkedAt: string;
  /** The identity the checker looked as (page/account ref), never a credential. */
  checkedAs: string;
  result: 'NOT_FOUND';
};

export const reservationExpiresAt = (preparedAt: Date) =>
  new Date(preparedAt.getTime() + TRANSFER_RESERVATION_TTL_MS).toISOString();

/** An unparseable expiry (old or damaged rows) counts as expired: never sendable forever. */
export function reservationExpired(reservation: any, now = new Date()): boolean {
  if (!reservation) return false;
  const expires = Date.parse(reservation.expiresAt);
  return !Number.isFinite(expires) || expires <= now.getTime();
}

/**
 * Validate the proof that the original post was checked and carries none of our comments.
 * Every field is required; a missing or malformed field is REPREPARE_PROOF_REQUIRED, a proof
 * naming another reservation is REPREPARE_PROOF_RESERVATION_MISMATCH, and a check older than
 * 10 minutes (or in the future) is REPREPARE_PROOF_STALE. The check must also be later than the
 * moment the old text stopped being sendable (its expiry; after a buyer cancel, the later of cancel and expiry): someone holding
 * the old text could still send it after an earlier check, and the post would get two comments.
 * That is REPREPARE_PROOF_TOO_EARLY. An unparseable moment (old or damaged rows) sets no bound.
 */
export function parseNotSentProof(raw: unknown, expectedReservationId: string, unsendableSince: unknown, now = new Date()): NotSentProof {
  const bad = () => new LeadError('REPREPARE_PROOF_REQUIRED');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad();
  const p = raw as Record<string, unknown>;
  if (Object.keys(p).some(k => !['reservationId', 'checkedAt', 'checkedAs', 'result'].includes(k))) throw bad();
  if (typeof p.reservationId !== 'string' || !p.reservationId) throw bad();
  if (typeof p.checkedAs !== 'string' || !p.checkedAs.trim() || p.checkedAs.length > 120 || /[\u0000-\u001f\u007f]/.test(p.checkedAs)) throw bad();
  if (p.result !== 'NOT_FOUND') throw bad();
  if (typeof p.checkedAt !== 'string' || !Number.isFinite(Date.parse(p.checkedAt))) throw bad();
  if (p.reservationId !== expectedReservationId) throw new LeadError('REPREPARE_PROOF_RESERVATION_MISMATCH');
  const age = now.getTime() - Date.parse(p.checkedAt);
  if (age < 0 || age > NOT_SENT_PROOF_MAX_AGE_MS) throw new LeadError('REPREPARE_PROOF_STALE');
  const since = typeof unsendableSince === 'string' ? Date.parse(unsendableSince) : NaN;
  if (Number.isFinite(since) && Date.parse(p.checkedAt) <= since) throw new LeadError('REPREPARE_PROOF_TOO_EARLY');
  return { reservationId: p.reservationId, checkedAt: new Date(p.checkedAt).toISOString(), checkedAs: p.checkedAs, result: 'NOT_FOUND' };
}

/**
 * When the prepared text stopped being sendable after a buyer cancel: the later of the cancel and
 * the expiry. A cancel does not take the text back from whoever is about to post it, so a check
 * made after the cancel but before the expiry proves nothing yet.
 */
export function cancelledTextUnsendableSince(delivery: any): string | undefined {
  const moments = [delivery?.cancelRequestedAt, delivery?.reservation?.expiresAt]
    .map(v => typeof v === 'string' ? Date.parse(v) : NaN).filter(Number.isFinite);
  return moments.length ? new Date(Math.max(...moments)).toISOString() : undefined;
}

/** Admin todo flag: the reservation expired and nothing was sent yet. Buyer responses never carry it. */
export function transferExpiredFlag(state: string, delivery: any, now = new Date()): boolean {
  return state === 'TRANSFER_RESERVED' && !!delivery?.reservation && !delivery.receipt
    && reservationExpired(delivery.reservation, now);
}

/**
 * A delivery registered after the reservation window still counts as delivered when nothing
 * else changed (no cancel, same consented content, lead still public, same route, and the
 * reservation was never re-prepared). Anything else needs review.
 */
export function deliveryReviewRequired(input: {
  afterCancel: boolean;
  contextChanged: boolean;
  outsideWindow: boolean;
  reprepared: boolean;
}): boolean {
  return input.afterCancel || input.contextChanged || (input.outsideWindow && input.reprepared);
}

/** The superseded reservation with this id, if a re-prepare moved it into history. */
export function supersededReservation(delivery: any, reservationId: string): any | null {
  const history = delivery?.reservationHistory;
  if (!Array.isArray(history)) return null;
  return history.find((h: any) => h?.reservation?.id === reservationId)?.reservation ?? null;
}

export const reservationHistoryOf = (delivery: any): any[] =>
  Array.isArray(delivery?.reservationHistory) ? delivery.reservationHistory : [];
