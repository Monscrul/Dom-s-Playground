import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { matches, type Grade, type Job, type Question, type RunResult, type SampleResult, type TestCase } from './model';
import { mutate, quota } from './store';

export const judgeConfigured = () => Boolean(process.env.JUDGE_URL && process.env.JUDGE_TOKEN);
const runSchema = z.object({
  status: z.enum(['ok', 'compile_error', 'runtime_error', 'timeout', 'output_limit', 'unavailable']),
  stdout: z.string(), stderr: z.string(), diagnostics: z.string(), durationMs: z.number(),
});
const offline: RunResult = { status: 'unavailable', stdout: '', stderr: '', diagnostics: '', durationMs: 0 };

async function contact(path: string, data?: { source: string; stdin: string }) {
  if (!judgeConfigured()) return null;
  try {
    const response = await fetch(new URL(path, process.env.JUDGE_URL), {
      method: data ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + process.env.JUDGE_TOKEN, ...(data ? { 'Content-Type': 'application/json' } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}), cache: 'no-store',
      signal: AbortSignal.timeout(data ? 16000 : 1500),
    });
    return response.ok ? response : null;
  } catch { return null; }
}

export const judgeReady = async () => Boolean(await contact('/health'));
export async function runCode(source: string, stdin: string): Promise<RunResult> {
  const response = await contact('/run', { source, stdin });
  if (!response) return offline;
  try { return runSchema.parse(await response.json()); } catch { return offline; }
}

async function checkCase(source: string, example: TestCase, question: Question): Promise<SampleResult> {
  const result = await runCode(source, example.stdin);
  return {
    ...result,
    input: example.stdin,
    expected: example.stdout,
    outcome: result.status !== 'ok' ? result.status : matches(result.stdout, example.stdout, question.comparison) ? 'passed' : 'wrong_answer',
  };
}

export async function checkCases(source: string, cases: TestCase[], question: Question) {
  const results: SampleResult[] = [];
  for (const example of cases) results.push(await checkCase(source, example, question));
  return results;
}

export async function gradeCode(source: string, question: Question, max: number): Promise<Grade> {
  const samples = await checkCases(source, question.samples, question);
  const privateResults = await checkCases(source, question.privateCases, question);
  const results = [...samples, ...privateResults];
  const cases = [...question.samples, ...question.privateCases];
  const pending = results.some(result => result.outcome === 'unavailable');
  const passedWeight = results.reduce((total, result, i) => total + (result.outcome === 'passed' ? cases[i].weight : 0), 0);
  const weight = cases.reduce((total, item) => total + item.weight, 0);
  return {
    status: pending ? 'pending' : 'graded', score: pending || !weight ? 0 : Math.round(max * passedWeight / weight * 100) / 100, max, samples,
    privatePassed: pending ? 0 : privateResults.filter(result => result.outcome === 'passed').length,
    privateTotal: privateResults.length,
    privateFailures: pending ? [] : [...new Set(privateResults.flatMap(result => result.outcome === 'passed' ? [] : [result.outcome]))],
  };
}

export type JobOutput = Pick<Job, 'grade' | 'results' | 'run'>;
type JobResult = { status: 'running' | 'complete' | 'pending' | 'limited'; output?: JobOutput };
export async function judgeJob(
  user: string, key: string, units: number, execute: () => Promise<JobOutput>,
): Promise<JobResult> {
  const id = 'job:' + createHash('sha256').update(user + ':' + key).digest('hex');
  const lease = randomUUID();
  const startedAt = Date.now();
  type Lease = (Job & { lease: string }) | null;
  const previous = await mutate<Lease, JobResult | null>('jobs', id, () => null, job => {
    if (job?.state === 'complete') return { next: job, value: { status: 'complete', output: job } };
    if (job?.state === 'running' && startedAt - job.startedAt < 360_000) return { next: job, value: { status: 'running' } };
    return { next: { id, key, state: 'running', startedAt, lease }, value: null };
  });
  if (previous) return previous;
  const finish = async (state: Job['state'], output?: JobOutput) => {
    await mutate<Lease, void>('jobs', id, () => null, job => ({
      next: job?.lease === lease ? { ...job, ...output, state } : job, value: undefined,
    }));
  };
  try {
    if (!(await quota('judge:' + user, Math.max(1, units), 150, 60_000))) {
      await finish('pending');
      return { status: 'limited' };
    }
    const output = await execute();
    const state = output.run?.status === 'unavailable' || output.grade?.status === 'pending' || output.results?.some(item => item.status === 'unavailable') ? 'pending' : 'complete';
    await finish(state, output);
    return { status: state, output };
  } catch (error) {
    await finish('pending');
    throw error;
  }
}
