// When MiniMax stops because the account's allowance is used up (or it is rate limited), every worker pauses instead
// of failing the job: the job goes back to the server's queue, the worker waits QUOTA_PAUSE_MS, and pages tell people
// the AI is overloaded (Hank 2026-12-04: 「worker因為token用完都要有負載過重的回饋警示」). Nothing is charged for a
// refused call. The text is MiniMax's own message; it is only matched here and never stored or sent anywhere.
export const QUOTA_PAUSE_MS = 5 * 60_000;
const ALLOWANCE = /(credit|allowance|quota|balance|usage limit|plan limit)/i;
const SHORTAGE = /(at least|top up|insufficient|not enough|exhaust|run out|ran out|exceed|used up|reached|recharge)/i;
const RATE_LIMIT = /(rate.?limit|too many requests)/i;

export function quotaRefusal(text) {
  const value = String(text ?? '');
  return RATE_LIMIT.test(value) || ALLOWANCE.test(value) && SHORTAGE.test(value);
}
