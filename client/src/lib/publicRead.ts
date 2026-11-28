import { api, ApiFailure, publicApi } from './marketplaceApi';

/** A read anyone may make, sent with the account's credentials when the browser holds some: the account then has
 *  its own request budget, and the answer may carry what only that account sees.
 *
 *  A browser keeps a sign-in for longer than the server honours it. Credentials the server no longer accepts must
 *  not take a public page away from the person looking at it, so such a read is made again the way a visitor's is.
 *  Only a refused sign-in (401) does this; every other failure is reported as it is. */
export function publicReadAs<T>(token: string | null, path: string, init: RequestInit = {}): Promise<T> {
  if (token === null) return publicApi<T>(path, init);
  return api<T>(token, path, init).catch((failure: unknown) => {
    const read = (init.method ?? 'GET').toUpperCase() === 'GET' && init.body == null;
    if (read && failure instanceof ApiFailure && failure.status === 401 && !init.signal?.aborted) return publicApi<T>(path, init);
    throw failure;
  });
}
