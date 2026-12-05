import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Node 25+ ships its own experimental global localStorage. Without the
// --localstorage-file flag it is undefined, and it shadows jsdom's version.
// Install a small in-memory Storage so tests behave the same on every Node version.
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    key: (i) => Array.from(data.keys())[i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

let usable = false;
try {
  usable = typeof globalThis.localStorage?.getItem === 'function';
} catch {
  usable = false;
}
if (!usable) {
  Object.defineProperty(globalThis, 'localStorage', {
    value: memoryStorage(),
    configurable: true,
    writable: true,
  });
}

afterEach(() => cleanup());
