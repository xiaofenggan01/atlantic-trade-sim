// 存档层：IndexedDB 主通道，内存兜底，隐私模式下仍可玩（降级不落盘）。
// 依据 r2-G2 存档方案：三仓精简为单仓双键，自动档加手动档。

import type { GameState } from './game.ts';

const DB = 'atlantic-trade';
const STORE = 'saves';

let memory: { auto?: string; manual?: string } = {};
let dbp: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbp;
}

export async function putSave(slot: 'auto' | 'manual', state: GameState): Promise<boolean> {
  const json = JSON.stringify(state);
  const db = await open();
  if (!db) { memory[slot] = json; return false; }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(json, slot);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => { memory[slot] = json; resolve(false); };
    } catch { memory[slot] = json; resolve(false); }
  });
}

export async function getSave(slot: 'auto' | 'manual'): Promise<GameState | null> {
  const db = await open();
  if (!db) return memory[slot] ? (JSON.parse(memory[slot]!) as GameState) : null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(slot);
      req.onsuccess = () => resolve(req.result ? (JSON.parse(String(req.result)) as GameState) : null);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export function exportSave(state: GameState): string {
  return JSON.stringify({ v: 2, state });
}

export function importSave(json: string): GameState | null {
  try {
    const obj = JSON.parse(json);
    if (obj && obj.v === 2 && obj.state && obj.state.seed) return obj.state as GameState;
    return null;
  } catch { return null; }
}
