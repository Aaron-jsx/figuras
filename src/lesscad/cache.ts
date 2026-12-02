import type { CadTheme, ExerciseSheet } from './types';

const DB_NAME = 'lesscad-studio-cache';
const DB_VERSION = 1;
const STORE_FILES = 'dwg-files';
const STORE_META = 'dwg-meta';

export const DEFAULT_DWG_FILENAME = 'OPERATIVIDAD DE LA DESCRIPTIVA - copia.dwg';
export const DEFAULT_DWG_URL = `/dwg/${encodeURIComponent(DEFAULT_DWG_FILENAME)}`;

interface CachedFileRecord {
  key: string;
  fileName: string;
  size: number;
  buffer: ArrayBuffer;
  cachedAt: number;
}

interface CachedMetaRecord {
  key: string;
  exercises: ExerciseSheet[];
  cachedAt: number;
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function getCachedDwgFile(key: string): Promise<CachedFileRecord | null> {
  try {
    const db = await openCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_FILES, 'readonly');
      const req = tx.objectStore(STORE_FILES).get(key);
      req.onsuccess = () => resolve((req.result as CachedFileRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function setCachedDwgFile(
  key: string,
  fileName: string,
  buffer: ArrayBuffer
): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).put({
        key,
        fileName,
        size: buffer.byteLength,
        buffer,
        cachedAt: Date.now(),
      } satisfies CachedFileRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Cache failure is non-fatal
  }
}

export async function getCachedExercises(key: string): Promise<ExerciseSheet[] | null> {
  try {
    const db = await openCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(`${key}:v4`);
      req.onsuccess = () => {
        const rec = req.result as CachedMetaRecord | undefined;
        resolve(rec?.exercises ?? null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function setCachedExercises(
  key: string,
  exercises: ExerciseSheet[]
): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({
        key: `${key}:v4`,
        exercises,
        cachedAt: Date.now(),
      } satisfies CachedMetaRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal
  }
}

const THEME_PREF_KEY = 'lesscad:theme';

export function getSavedTheme(): CadTheme {
  try {
    const val = localStorage.getItem(THEME_PREF_KEY);
    return val === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(theme: CadTheme): void {
  try {
    localStorage.setItem(THEME_PREF_KEY, theme);
  } catch {
    // Ignore
  }
}
