import { timingSafeEqual } from 'node:crypto';
import { sweepDeadlines } from '@/lib/exams';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const token = process.env.WORKBENCH_MAINTENANCE_TOKEN;
  const value = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + token);
  if (!token || value.length !== expected.length || !timingSafeEqual(value, expected)) {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 });
  }
  return Response.json({ accountsProcessed: await sweepDeadlines() });
}
