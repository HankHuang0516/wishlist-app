// Judging a seller change whose answer never arrived whole (board card 1477).
// Pure logic, no React Native: the screen sends the change exactly once, then
// re-reads the list (GET only) and this decides what can honestly be said.

export type OutcomeRow = { id: string; version: number; status: string };
export type Outcome = 'done' | 'unchanged' | 'unknown';

export const UNKNOWN_COPY = '操作結果尚未確認，正在重新讀取最新狀態；勿連續重送。';
export const STILL_UNKNOWN_COPY = '操作結果尚未確認，請重新載入最新狀態；勿連續重送。';

/** A failure after which the change may or may not have been made: no answer,
 *  a gateway answer (502/503/504), or an answer cut off halfway (the parser's
 *  default "data is wrong" for a null body). A 409 or another explicit server
 *  refusal is an answer, not an unknown. */
export function outcomeUnknown(failure: unknown, incompleteMessage: string): boolean {
  const status = typeof (failure as { status?: unknown } | null)?.status === 'number'
    ? (failure as { status: number }).status : 0;
  if (status) return [502, 503, 504].includes(status);
  if (failure instanceof Error && failure.message === incompleteMessage) return true;
  return failure instanceof TypeError ||
    failure instanceof Error && (failure.message.startsWith('fetch failed') ||
      ['TimeoutError', 'AbortError', 'NetworkError', 'CannotConnect'].includes(failure.name));
}

/** Compare the row before the change with the row the re-read found, by id,
 *  version and status only. Not found (it may be past the first page), a
 *  version that moved more than once, or a status that is not the expected
 *  one can prove neither success nor failure. */
export function judgeOutcome(before: OutcomeRow, expectedStatus: string | null,
  after: OutcomeRow | null | undefined): Outcome {
  if (!after || after.id !== before.id) return 'unknown';
  if (after.version === before.version && after.status === before.status) return 'unchanged';
  if (after.version === before.version + 1 && (!expectedStatus || after.status === expectedStatus)) return 'done';
  return 'unknown';
}

export function outcomeCopy(outcome: Outcome, success: string): string {
  return outcome === 'done' ? success :
    outcome === 'unchanged' ? '操作沒有變更，商品維持原來的狀態。' : STILL_UNKNOWN_COPY;
}
