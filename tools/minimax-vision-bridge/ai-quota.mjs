// When MiniMax stops because the account's allowance is used up, or it is rate limiting us, every worker pauses instead
// of failing the job: the job goes back to the server's queue with the cause, the worker waits QUOTA_PAUSE_MS, and
// pages tell people the AI is overloaded (Hank 2026-12-04: 「worker因為token用完都要有負載過重的回饋警示」).
// Nothing is charged for a refused call. MiniMax's own text is only matched here, never stored or sent.
// Only whole refusal phrases count: a message that merely mentions credits and something else exceeded is not one.
export const QUOTA_PAUSE_MS = 5 * 60_000;
const ALLOWANCE = [
  /needs? at least \d[\d,]* credits?/i,
  /equivalent plan allowance/i,
  /\b(insufficient|not enough) (credits?|balance|quota|allowance)\b/i,
  /\b(credits?|balance|quota|allowance) (has |have |is |was )?(run out|ran out|been used up|used up|been exhausted|exhausted)\b/i,
  /\bquota (exceeded|reached)\b|\bexceeded (your |the )?(quota|allowance|plan limit)\b/i,
  /\btop up (your )?credits?\b/i,
];
const RATE_LIMIT = [/\brate[ -]?limit(ed| exceeded| reached)?\b/i, /\btoo many requests\b/i];

// 'ALLOWANCE', 'RATE_LIMIT' or null. `status` is a structured code from the tool, when it gives one (429 = rate limit).
export function aiRefusal(text, status) {
  const value = String(text ?? '');
  if (ALLOWANCE.some(pattern => pattern.test(value))) return 'ALLOWANCE';
  if (Number(status) === 429 || RATE_LIMIT.some(pattern => pattern.test(value))) return 'RATE_LIMIT';
  return null;
}
export const quotaRefusal = (text, status) => aiRefusal(text, status) !== null;
