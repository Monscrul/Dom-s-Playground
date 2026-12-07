import 'server-only';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import type { Account } from './model';
import { hosted, required, supabaseUrl } from './store';

const secure = hosted || process.env.WORKBENCH_SECURE_COOKIES === 'true';
const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, secure, path: '/' };
const maxAge = 60 * 60 * 24 * 30;
const ownerId = 'local-owner';
const guestCookie = 'cw_guest';
const ownerCookie = 'cw_owner';
const localSecret = () => process.env.WORKBENCH_SESSION_SECRET || process.env.WORKBENCH_OWNER_PASSWORD;

function same(a: string, b: string) {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}
function sign(value: string) {
  const secret = localSecret();
  return secret ? createHmac('sha256', secret).update(value).digest('base64url') : '';
}

async function supabase() {
  const jar = await cookies();
  return createServerClient(supabaseUrl(), required('SUPABASE_PUBLISHABLE_KEY'), {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: values => values.forEach(({ name, value, options }) => jar.set(name, value, { ...options, httpOnly: true })),
    },
  });
}

export async function account(): Promise<Account | null> {
  if (hosted) {
    const client = await supabase();
    const { data: { user } } = await client.auth.getUser();
    if (!user) return null;
    const { data, error } = await client.from('workbench_owners').select('user_id').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    return { id: user.id, email: user.email, owner: Boolean(data), guest: false };
  }

  const jar = await cookies();
  const token = jar.get(ownerCookie)?.value;
  if (token && localSecret()) {
    const [expires, signature] = token.split('.');
    if (signature && Number(expires) > Date.now() && same(signature, sign('owner.' + expires))) {
      return { id: ownerId, email: process.env.WORKBENCH_OWNER_EMAIL || 'owner@workbench.local', owner: true, guest: false };
    }
  }
  let guest = jar.get(guestCookie)?.value ?? '';
  const [id, signature] = guest.split('.');
  if (!/^[0-9a-f-]{36}$/.test(id) || (localSecret() && (!signature || !same(signature, sign('guest.' + id))))) {
    const fresh = randomUUID();
    guest = localSecret() ? fresh + '.' + sign('guest.' + fresh) : fresh;
    jar.set(guestCookie, guest, { ...cookieOptions, maxAge: maxAge * 12 });
  }
  return { id: 'local-guest-' + guest.split('.')[0], owner: false, guest: true };
}

export async function login(email: string, password: string) {
  if (hosted) {
    const client = await supabase();
    const { error } = await client.auth.signInWithPassword({ email, password });
    return !error;
  }
  const expected = process.env.WORKBENCH_OWNER_PASSWORD;
  const expectedEmail = process.env.WORKBENCH_OWNER_EMAIL || 'owner@workbench.local';
  if (!expected || !same(email.toLowerCase(), expectedEmail.toLowerCase()) || !same(password, expected)) return false;
  const expires = String(Date.now() + maxAge * 1000);
  (await cookies()).set(ownerCookie, expires + '.' + sign('owner.' + expires), { ...cookieOptions, maxAge });
  return true;
}

export async function logout() {
  if (hosted) await (await supabase()).auth.signOut();
  else (await cookies()).delete(ownerCookie);
}
