import { AsyncLocalStorage } from 'node:async_hooks';

export type RequestContextData = {
  requestId: string;
  userId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
};

const storage = new AsyncLocalStorage<RequestContextData>();

/** Konteks per request (user, IP, user agent) untuk audit dan kolom createdBy/updatedBy. */
export const RequestContext = {
  run<T>(data: RequestContextData, fn: () => T): T {
    return storage.run({ ...data }, fn);
  },

  get(): RequestContextData | null {
    return storage.getStore() ?? null;
  },

  setUserId(userId: string): void {
    const store = storage.getStore();
    if (store) store.userId = userId;
  },
};
