import 'server-only';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { blankActivity, type Activity } from './model';
import { seedBank } from './seed';
import { addPrefinalPointers } from './prefinal-pointers';

export const hosted = process.env.WORKBENCH_MODE === 'supabase';
const tables = { bank: 'workbench_bank', activity: 'workbench_activity', jobs: 'workbench_jobs' } as const;
type Kind = keyof typeof tables;
type Row<T> = { id: string; version: number; payload: T };
type Mutation<T, R> = { next: T; value: R };

export const supabaseUrl = () => required('SUPABASE_URL');
export function required(key: string) {
  const value = process.env[key];
  if (!value) throw new Error(`Missing environment variable ${key}.`);
  return value;
}

type StorageRow = { id: string; version: number; payload: unknown; next_deadline: number | null };
type StorageTable = { Row: StorageRow; Insert: StorageRow; Update: Partial<StorageRow>; Relationships: [] };
type Database = {
  public: {
    Tables: { [K in typeof tables[Kind]]: StorageTable };
    Views: Record<never, never>;
    Functions: Record<never, never>;
  };
};
let service: SupabaseClient<Database> | undefined;
export function admin() {
  return service ??= createClient<Database>(supabaseUrl(), required('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

let sqlite: DatabaseSync | undefined;
function database() {
  if (hosted) throw Error('Local database is disabled.');
  if (process.env.NODE_ENV === 'production' && process.env.WORKBENCH_MODE !== 'local') {
    throw Error('Set WORKBENCH_MODE explicitly for a production build.');
  }
  if (!sqlite) {
    const path = resolve(process.env.WORKBENCH_DATA || '.workbench/workbench.sqlite');
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    sqlite = new DatabaseSync(path);
    sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    for (const table of Object.values(tables)) {
      sqlite.exec(`CREATE TABLE IF NOT EXISTS ${table} (
        id TEXT PRIMARY KEY, version INTEGER NOT NULL, payload TEXT NOT NULL, next_deadline INTEGER
      );`);
    }
    sqlite.exec('CREATE INDEX IF NOT EXISTS activity_deadline_idx ON workbench_activity (next_deadline) WHERE next_deadline IS NOT NULL;');
  }
  return sqlite;
}

async function get<T>(kind: Kind, id: string): Promise<Row<T> | null> {
  const table = tables[kind];
  if (hosted) {
    const { data, error } = await admin().from(table).select('id,version,payload').eq('id', id).maybeSingle();
    if (error) throw error;
    return data as Row<T> | null;
  }
  const row = database().prepare(`SELECT id,version,payload FROM ${table} WHERE id=?`).get(id);
  return row ? { id, version: Number(row.version), payload: JSON.parse(String(row.payload)) } : null;
}

function deadline(activity: Activity) {
  const values = activity.attempts.flatMap(attempt => attempt.deadline === null ? [] : [attempt.deadline]);
  return values.length ? Math.min(...values) : null;
}

async function set<T>(kind: Kind, id: string, current: Row<T> | null, payload: T): Promise<boolean> {
  const table = tables[kind];
  const next = kind === 'activity' ? deadline(payload as Activity) : null;
  const version = (current?.version ?? 0) + 1;
  if (hosted) {
    const row = { id, version, payload, next_deadline: next };
    if (!current) {
      const { error } = await admin().from(table).insert(row);
      if (error?.code === '23505') return false;
      if (error) throw error;
      return true;
    }
    const { data, error } = await admin().from(table).update(row).eq('id', id).eq('version', current.version).select('id');
    if (error) throw error;
    return data.length === 1;
  }
  const sql = current
    ? `UPDATE ${table} SET id=?,version=?,payload=?,next_deadline=? WHERE id=? AND version=?`
    : `INSERT OR IGNORE INTO ${table} (id,version,payload,next_deadline) VALUES (?,?,?,?)`;
  const args = [id, version, JSON.stringify(payload), next, ...(current ? [id, current.version] : [])];
  return database().prepare(sql).run(...args).changes === 1;
}

export async function mutate<T, R>(kind: Kind, id: string, initial: () => T, apply: (data: T) => Mutation<T, R>): Promise<R> {
  for (let retry = 0; retry < 16; retry++) {
    const current = await get<T>(kind, id);
    const data = current?.payload ?? initial();
    const { next, value } = apply(data);
    if (current && next === data) return value;
    if (await set(kind, id, current, next)) return value;
  }
  throw Error('The record changed concurrently. Please retry.');
}

export const changeBank = <R>(apply: (bank: ReturnType<typeof seedBank>) => Mutation<ReturnType<typeof seedBank>, R>) =>
  mutate('bank', 'default', seedBank, bank => apply(addPrefinalPointers(bank)));
export const readBank = () => changeBank(bank => ({ next: bank, value: bank }));

export const readActivity = async (id: string) => (await get<Activity>('activity', id))?.payload ?? blankActivity();
export const changeActivity = <R>(id: string, apply: (activity: Activity) => Mutation<Activity, R>) =>
  mutate('activity', id, blankActivity, apply);

export async function dueAccounts(now: number) {
  if (hosted) {
    const { data, error } = await admin().from(tables.activity).select('id').lte('next_deadline', now).order('next_deadline').limit(30);
    if (error) throw error;
    return data.map(row => String(row.id));
  }
  return database().prepare('SELECT id FROM workbench_activity WHERE next_deadline <= ? ORDER BY next_deadline LIMIT 30')
    .all(now).map(row => String(row.id));
}

export async function quota(id: string, amount: number, limit: number, windowMs: number) {
  return mutate('jobs', 'quota:' + id, () => [] as { at: number; amount: number }[], events => {
    const now = Date.now();
    const recent = events.filter(event => event.at > now - windowMs);
    if (recent.reduce((count, event) => count + event.amount, 0) + amount > limit) return { next: recent, value: false };
    return { next: [...recent, { at: now, amount }], value: true };
  });
}
