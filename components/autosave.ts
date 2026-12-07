'use client';

import { useCallback, useRef, useState } from 'react';
import { api, errorText } from './shared';

type Change = { action: string; payload: Record<string, unknown> };

export function useAutosave() {
  const pending = useRef(new Map<string, Change>());
  const storage = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inFlight = useRef<Promise<void> | null>(null);
  const [status, statusChanged] = useState<'saved' | 'saving' | 'failed'>('saved');
  const [problem, setProblem] = useState('');

  function remember() {
    if (!storage.current) return;
    try {
      if (pending.current.size) localStorage.setItem(storage.current, JSON.stringify([...pending.current]));
      else localStorage.removeItem(storage.current);
    } catch { /* Server autosave remains available. */ }
  }

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inFlight.current) return inFlight.current;
    if (!pending.current.size) return;
    statusChanged('saving');
    const sync = async () => {
      try {
        while (pending.current.size) {
          const [key, change] = pending.current.entries().next().value!;
          await api(change.action, change.payload);
          if (pending.current.get(key) === change) {
            pending.current.delete(key);
            remember();
          }
        }
        statusChanged('saved');
        setProblem('');
      } catch (error) {
        statusChanged('failed');
        setProblem(errorText(error));
        throw error;
      } finally {
        inFlight.current = null;
      }
    };
    inFlight.current = sync();
    return inFlight.current;
  }, []);

  const setup = useCallback(async (accountId?: string) => {
    clearTimeout(timer.current);
    await inFlight.current?.catch(() => {});
    const next = accountId ? 'c-workbench-pending:' + accountId : '';
    if (next === storage.current) return;
    storage.current = next;
    pending.current.clear();
    statusChanged('saved');
    setProblem('');
    if (!next) return;
    try {
      const cached = localStorage.getItem(next);
      if (cached) pending.current = new Map(JSON.parse(cached));
    } catch { pending.current.clear(); }
    await flush().catch(() => {});
  }, [flush]);

  const stage = useCallback((key: string, action: string, payload: Record<string, unknown>) => {
    const existing = pending.current.get(key);
    pending.current.set(key, { action, payload: { ...existing?.payload, ...payload } });
    remember();
    statusChanged('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush().catch(() => {}); }, 320);
  }, [flush]);

  return { setup, flush, stage, status, problem };
}
export type Autosave = ReturnType<typeof useAutosave>;
