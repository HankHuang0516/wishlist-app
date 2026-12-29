import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeDeletionJournal, parseDeletionJournal, deletionApi } from '../accountDeletion';
import { recoveryLink } from '../authFlow';
import { clearErasedSession, createDeletionRecovery } from '../deletionRecovery';
import { hasProductNoticeAck } from '../productNotice';
import { serviceAddress, serviceLabel } from '../serviceAddress';
import { encodeSession, restoreSession, SESSION_KEY } from '../session';
import service from '../../service.json';

const kept = vi.hoisted(() => new Map<string, string>());
vi.mock('expo-crypto', () => ({ CryptoDigestAlgorithm: { SHA256: 'SHA256' }, randomUUID: () => crypto.randomUUID(),
  digestStringAsync: async (_: string, value: string) => createHash('sha256').update(value).digest('hex') }));
vi.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: '', getItemAsync: async (key: string) => kept.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { kept.set(key, value); }, deleteItemAsync: async (key: string) => { kept.delete(key); } }));

// What 2.0.27 wrote, literally: nothing here comes from the code under test.
const OLD = 'https://wishlist-app-production.up.railway.app', NEW = 'https://wishlist.eclawbot.com', other = 'https://elsewhere.example';
const token = 'aaa.bbb.ccc', action = 'c373af4c-cfe6-4475-b3f7-0c218efdec45', proof = 'a'.repeat(64);
const session = JSON.stringify({ version: 2, apiBase: OLD, token });
const journal = { version: 1, apiBase: OLD, userId: 42, clientActionId: action, originalToken: token };
const filed = createHash('sha256').update(OLD).digest('hex');
const box = (values = new Map<string, string>()) => ({ values, get: async (key: string) => values.get(key) ?? null, set: async (key: string, value: string) => { values.set(key, value); }, remove: async (key: string) => { values.delete(key); } });

describe('updating 2.0.27, which called Railway', () => {
  beforeEach(() => { kept.clear(); vi.stubGlobal('__DEV__', false); });
  it('calls our own domain', () => { expect(service.apiUrl).toBe(NEW + '/api'); expect(serviceAddress(serviceLabel(service.apiUrl))).toBe(NEW); });

  it('stays signed in', async () => {
    const remove = vi.fn();
    expect(await restoreSession(service.apiUrl, { get: async () => session, remove }, async () => ({ id: 42, phoneNumber: '0900000000' }))).toMatchObject({ kind: 'authenticated', token });
    expect(remove).not.toHaveBeenCalled();
    expect(encodeSession(service.apiUrl, token)).toBe(session);
  });
  it('gives the sign-in to no other service, either way', async () => {
    const getMe = vi.fn();
    expect(await restoreSession(other, { get: async () => session, remove: vi.fn() }, getMe)).toEqual({ kind: 'different-service' });
    expect(await restoreSession(service.apiUrl, { get: async () => session.replace(OLD, other), remove: vi.fn() }, getMe)).toEqual({ kind: 'different-service' });
    expect(await restoreSession(service.apiUrl, { get: async () => session.replace(OLD, OLD + '.example'), remove: vi.fn() }, getMe)).toEqual({ kind: 'different-service' });
    expect(getMe).not.toHaveBeenCalled();
  });
  it('finds a message that was not sent yet', async () => {
    const { pendingRequestKey, privatePendingStore } = await import('../nativePendingStore');
    const key = await pendingRequestKey(service.apiUrl, 42, 'message.' + action);
    expect(key).toBe(`wishlist.pending.v1.${filed}.42.message.${action}`);
    kept.set(key, JSON.stringify({ v: 1, generation: action, count: 1 })); kept.set(`${key}.${action}.0`, 'still here');
    expect(await privatePendingStore.get(key)).toBe('still here');
  });
  it('finishes an account deletion it had begun, at the new address', async () => {
    const store = box(new Map([['deletion', JSON.stringify({ version: 1, journal, proof: null })], [SESSION_KEY, session]]));
    const recovery = createDeletionRecovery(store, 'deletion', service.apiUrl), found = (await recovery.read())!;
    expect(found).toEqual(journal);
    expect(parseDeletionJournal(encodeDeletionJournal(service.apiUrl, 42, token, action), service.apiUrl)).toEqual(journal);
    const fetcher = vi.fn(async (_url: string) => new Response('{}', { headers: { 'Content-Type': 'application/json' } })); vi.stubGlobal('fetch', fetcher);
    await deletionApi(found)('/users/me'); expect(String(fetcher.mock.calls[0][0])).toBe(NEW + '/api/users/me'); vi.unstubAllGlobals();
    await clearErasedSession(store, found); expect(store.values.has(SESSION_KEY)).toBe(false);
    expect(() => parseDeletionJournal(JSON.stringify(journal), other)).toThrow();
  });
  it('knows the notice that was already read', () => {
    expect(hasProductNoticeAck(JSON.stringify({ version: 1, revision: 'weesh-to-wishlist-2026-09', apiBase: OLD }), service.apiUrl)).toBe(true);
  });
  it('opens a password link from either address and from no other', () => {
    for (const address of [OLD, NEW]) expect(recoveryLink(`${address}/reset-password?token=${proof}`, service.apiUrl)).toMatchObject({ mode: 'reset' });
    expect(recoveryLink(`${other}/reset-password?token=${proof}`, service.apiUrl)).toBeNull();
  });
});
