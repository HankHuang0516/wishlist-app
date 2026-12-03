export const BILLING_PRODUCTS = [
    { id: 'wishlist_sponsor_90', kind: 'SPONSOR', amount: 90, currency: 'TWD', credits: 0 },
    { id: 'wishlist_premium_monthly', kind: 'SUBSCRIPTION', amount: 90, currency: 'TWD', credits: 0 },
    { id: 'wishlist_marketing_10', kind: 'MARKETING_CREDITS', amount: 1, currency: 'USD', credits: 10 },
] as const;
export type BillingProductId = typeof BILLING_PRODUCTS[number]['id'];
export type BillingProvider = 'APPLE' | 'GOOGLE';
export type BillingEnvironment = 'Production' | 'Sandbox';
export function billingProduct(id: unknown) { return BILLING_PRODUCTS.find(product => product.id === id); }
export class BillingError extends Error {
    constructor(readonly code: string, readonly status = 503) { super(code); }
}
export function billingEnvironment(userId: number): BillingEnvironment {
    return (process.env.BILLING_SANDBOX_USER_IDS ?? '').split(',').some(id => id.trim() === String(userId)) ? 'Sandbox' : 'Production';
}
// Accounts named in PREMIUM_TEST_USER_IDS have 尊榮 without a store receipt (Hank 2026-12-03, his own test account). A Play
// license tester's test subscription lapses after about 30 minutes, so a receipt can never keep a test account on 尊榮.
// Only the 尊榮 benefits follow (unlimited 代問, 100 marketing uses a month); no permanent marketing credits are made.
export function premiumTestAccount(userId: number) {
    return (process.env.PREMIUM_TEST_USER_IDS ?? '').split(',').some(id => id.trim() === String(userId));
}
export function billingEnabled(provider: BillingProvider) {
    const receiptKey = process.env.BILLING_RECEIPT_KEY?.trim();
    if (!receiptKey || Buffer.from(receiptKey, 'base64').length !== 32) return false;
    return provider === 'APPLE' ? process.env.APPLE_BILLING_ENABLED === '1' &&
        !!process.env.APPLE_IAP_PRIVATE_KEY?.trim() && !!process.env.APPLE_IAP_KEY_ID?.trim() && !!process.env.APPLE_IAP_ISSUER_ID?.trim()
        : process.env.GOOGLE_BILLING_ENABLED === '1' && !!process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim();
}
export function billingPurchasesAvailable(provider: BillingProvider,userId:number) {
    const environment = billingEnvironment(userId);
    const globalFlag = environment === 'Sandbox' ? 'BILLING_SANDBOX_ENABLED' : 'BILLING_PRODUCTION_ENABLED';
    const platformFlag = `${provider}_BILLING_${environment === 'Sandbox' ? 'SANDBOX' : 'PRODUCTION'}_ENABLED`;
    // A provider can launch after its own store is ready, while the other
    // platform remains in review. This gates NEW checkout only: keep provider
    // verification configured so existing purchases can still be reconciled.
    // Unset platform flags preserve the previous global-gate behaviour.
    return billingEnabled(provider) && process.env[globalFlag] === '1' &&
        (process.env[platformFlag] === undefined || process.env[platformFlag] === '1');
}
