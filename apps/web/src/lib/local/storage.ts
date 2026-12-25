/** Akses penyimpanan web dengan fallback memori bila localStorage tidak tersedia. */
const memoryStore = new Map<string, string>();

function resolveStorage(): Storage | null {
  try {
    const scope = globalThis as typeof globalThis & { localStorage?: Storage; window?: Window };
    const candidate = scope.localStorage ?? scope.window?.localStorage;
    return candidate ?? null;
  } catch {
    return null;
  }
}

export function readItem(key: string): string | null {
  try {
    const storage = resolveStorage();
    if (storage) {
      const value = storage.getItem(key);
      if (value !== null) return value;
    }
  } catch {
    // Abaikan kegagalan akses penyimpanan dan pakai fallback memori.
  }
  return memoryStore.get(key) ?? null;
}

export function writeItem(key: string, value: string): void {
  const storage = resolveStorage();
  if (storage) {
    try {
      storage.setItem(key, value);
      memoryStore.delete(key);
      return;
    } catch (error) {
      // Kuota penuh harus dilaporkan ke pemanggil; kegagalan lain memakai memori.
      const name =
        error && typeof error === 'object' && 'name' in error
          ? String((error as { name?: unknown }).name ?? '')
          : '';
      if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') {
        throw error;
      }
    }
  }
  memoryStore.set(key, value);
}

export function removeItem(key: string): void {
  try {
    resolveStorage()?.removeItem(key);
  } catch {
    // abaikan
  }
  memoryStore.delete(key);
}

/** Hanya untuk pengujian: memastikan fallback memori tidak menahan nilai lama. */
export function clearMemoryFallback(): void {
  memoryStore.clear();
}
