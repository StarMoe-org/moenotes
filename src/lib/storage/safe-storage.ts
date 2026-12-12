export function safeGetLocalStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export interface SafeStorageWriteResult {
  ok: boolean;
  quotaExceeded: boolean;
}

function isQuotaExceededError(error: unknown): boolean {
  if (typeof DOMException !== "undefined" && error instanceof DOMException) {
    return (
      error.name === "QuotaExceededError" ||
      error.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      error.code === 22 ||
      error.code === 1014
    );
  }
  if (typeof error === "object" && error !== null) {
    const record = error as { name?: unknown; code?: unknown };
    return (
      record.name === "QuotaExceededError" ||
      record.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      record.code === 22 ||
      record.code === 1014
    );
  }
  return false;
}

export function safeSetLocalStorageWithResult(key: string, value: string): SafeStorageWriteResult {
  if (typeof window === "undefined") {
    return { ok: false, quotaExceeded: false };
  }
  try {
    window.localStorage.setItem(key, value);
    return { ok: true, quotaExceeded: false };
  } catch (error) {
    return { ok: false, quotaExceeded: isQuotaExceededError(error) };
  }
}

export function safeSetLocalStorage(key: string, value: string): void {
  void safeSetLocalStorageWithResult(key, value);
}

export function safeRemoveLocalStorage(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage failures
  }
}

export function safeGetSessionStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSetSessionStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // ignore storage failures
  }
}

export function safeRemoveSessionStorage(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // ignore storage failures
  }
}
