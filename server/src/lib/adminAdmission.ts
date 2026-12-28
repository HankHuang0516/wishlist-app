import { createHash, timingSafeEqual } from 'node:crypto';

export type AdminAdmission = 'DISABLED' | 'DENIED' | 'AUTHORIZED';

// Marketplace moderation uses only the existing server-held admin credential.
// Callers pass the x-admin-key header explicitly, never a query value, JWT role,
// body property or a key embedded in the mobile bundle. No value is logged.
export function adminHeaderAdmission(expected: unknown, supplied: unknown): AdminAdmission {
    if (typeof expected !== 'string' || !expected || expected.length > 4096) return 'DISABLED';
    if (typeof supplied !== 'string' || !supplied || supplied.length > 4096) return 'DENIED';
    // Fixed-length digests avoid timingSafeEqual length exceptions. Do not trim
    // or normalize credentials: an altered header must never become the key.
    const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();
    return timingSafeEqual(digest(expected), digest(supplied)) ? 'AUTHORIZED' : 'DENIED';
}

// While the admin key is being replaced, the one before it keeps working until a
// fixed time, so every tool can move over without a gap. Both variables are
// required; past the time (or without a readable one) only the current key counts.
export function previousAdminKey(now = Date.now()): string | undefined {
    const previous = process.env.ADMIN_API_KEY_PREVIOUS, until = Date.parse(process.env.ADMIN_API_KEY_PREVIOUS_UNTIL ?? '');
    return previous && previous !== process.env.ADMIN_API_KEY && until > now ? previous : undefined;
}

export type AdminKeyUsed = 'current' | 'previous';
export function adminKeyAdmission(expected: unknown, supplied: unknown): { admission: AdminAdmission; used?: AdminKeyUsed } {
    const admission = adminHeaderAdmission(expected, supplied);
    if (admission !== 'DENIED') return admission === 'AUTHORIZED' ? { admission, used: 'current' } : { admission };
    // Only stands in for the configured server key, never for another credential.
    const previous = expected === process.env.ADMIN_API_KEY ? previousAdminKey() : undefined;
    return previous && adminHeaderAdmission(previous, supplied) === 'AUTHORIZED' ? { admission: 'AUTHORIZED', used: 'previous' } : { admission };
}

// How often each key was used, one log line a minute at most: counts and the route
// group only, never a value, an address or an id.
const counts = new Map<string, number>();
let timer: NodeJS.Timeout | undefined;
export function flushAdminKeyUse(log: (line: string) => void = console.log) {
    timer = undefined;
    if (counts.size) log('[admin-key] ' + [...counts].map(([k, n]) => `${k}=${n}`).join(' '));
    counts.clear();
}
export function countAdminKeyUse(used: AdminKeyUsed, path: string) {
    const group = /^\/api\/([a-z-]{1,40})(?=\/|$)/.exec(path)?.[1] ?? 'other', key = used === 'current' ? used : `${used}:${group}`;
    if (counts.size < 50 || counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
    if (!timer && previousAdminKey()) { timer = setTimeout(() => flushAdminKeyUse(), 60_000); timer.unref(); }
    else if (!timer) counts.clear();
}
