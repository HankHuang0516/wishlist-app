import { ListingInputError } from './listingRules';

// Legacy clients (App ≤ 2.0.26) ask for a one-hour check-in. Current clients
// send untilListingEnd: the seller's consent then lasts until the listing ends
// (sold, removed or expired) and survives extensions; it can be stopped anytime.
export const MAP_CHECK_IN_MS = 60 * 60 * 1000;
export function mapPresenceBody(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ListingInputError('body');
    const body = value as Record<string, unknown>;
    if (Object.keys(body).some(key => !['expectedVersion', 'display', 'consentToMap', 'untilListingEnd'].includes(key)) ||
        !Number.isSafeInteger(body.expectedVersion) || Number(body.expectedVersion) < 1 || Number(body.expectedVersion) > 2147483646 ||
        typeof body.display !== 'boolean' || (body.consentToMap !== undefined && typeof body.consentToMap !== 'boolean') ||
        (body.untilListingEnd !== undefined && typeof body.untilListingEnd !== 'boolean') || (body.untilListingEnd === true && !body.display) ||
        (body.display && body.consentToMap !== true)) throw new ListingInputError('consentToMap', '請明確同意在地圖顯示商品大約位置，或選擇不顯示');
    return { expectedVersion: Number(body.expectedVersion), display: body.display, untilListingEnd: body.display && body.untilListingEnd === true };
}
export function mapPresenceUntil(display: boolean, now: Date, expiresAt: Date, untilListingEnd = false) {
    if (!display) return null;
    return untilListingEnd ? expiresAt : new Date(Math.min(now.getTime() + MAP_CHECK_IN_MS, expiresAt.getTime()));
}
