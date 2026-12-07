import { z } from 'zod';
import { account, login, logout } from '@/lib/auth';
import { exportBank, importPreview, mergeBank, parseBank } from '@/lib/bank';
import { attemptView, closeSection, newAttempt, publicQuestion, reveal, settle, settledActivity, summary } from '@/lib/exams';
import { checkCases, gradeCode, judgeJob, judgeReady, runCode } from '@/lib/grader';
import {
  blankActivity, examIssues, examSchema, freshPractice, idSchema, ioSchema, matches,
  questionIssues, questionSchema, sourceSchema, starter, type Account, type Activity, type Attempt, type Bootstrap,
  type Exam, type Grade, type Question, type QuestionRecord,
} from '@/lib/model';
import { changeActivity, changeBank, hosted, quota, readBank } from '@/lib/store';

export const runtime = 'nodejs';
export const maxDuration = 300;

class RequestError extends Error {
  constructor(message: string, readonly status = 400, readonly fields?: Record<string, string>) { super(message); }
}
const fail = (message: string, status = 400, fields?: Record<string, string>): never => { throw new RequestError(message, status, fields); };
const respond = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const signedIn = (user: Account | null) => user ?? fail('Sign in to save your work and run programs.', 401);
const owner = (user: Account | null) => {
  if (!user?.owner) fail('Sign in with the owner account to use Question Studio.', 403);
  return user!;
};
const contains = (data: Record<string, unknown>, key: string) => Object.hasOwn(data, key);
const findAttempt = (activity: Activity, id: string) => activity.attempts.find(item => item.id === id) ?? fail('Attempt not found.', 404);
const findQuestion = (records: QuestionRecord[], id: string) => records.find(item => item.draft.id === id) ?? fail('Question not found.', 404);
const published = (record: QuestionRecord) => record.published && !record.archived ? record.published : fail('This question is not published.', 404);

async function bootstrap(user: Account | null): Promise<Bootstrap> {
  const [bank, activity, judge] = await Promise.all([
    readBank(), user ? settledActivity(user.id) : blankActivity(), judgeReady(),
  ]);
  return {
    account: user, local: !hosted, judge,
    questions: bank.questions.flatMap(record => record.published && !record.archived ? [publicQuestion(record.published, record.revision)] : []),
    exams: bank.exams.flatMap(record => record.published ? [{ ...record.published, available: !Object.keys(examIssues(record.published, bank.questions)).length }] : []),
    attempts: activity.attempts.map(summary).reverse(),
    practice: activity.practice,
    playground: activity.playground,
  };
}

async function updateAttempt(user: Account, id: string, change: (attempt: Attempt) => Attempt) {
  return changeActivity(user.id, data => {
    const activity = settle(data, Date.now());
    const attempt = findAttempt(activity, id);
    const updated = change(attempt);
    return {
      next: updated === attempt ? activity : { ...activity, attempts: activity.attempts.map(item => item.id === id ? updated : item) },
      value: attemptView(updated),
    };
  });
}

const actionSchema = z.object({ action: z.string().max(40) }).passthrough();
const attemptId = z.object({ id: idSchema });
const questionId = z.object({ questionId: idSchema });
const jobId = z.object({ jobId: z.uuid() });
const custom = z.object({ source: sourceSchema, stdin: ioSchema });
const patch = z.object({
  id: idSchema, questionId: idSchema,
  draft: sourceSchema.optional(), answer: ioSchema.optional(), stdin: ioSchema.optional(),
  flagged: z.boolean().optional(), position: z.number().int().min(0).max(49).optional(),
});
const scorePatch = z.object({ id: idSchema, questionId: idSchema, index: z.number().int().min(0).max(15), selected: z.boolean() });

async function dispatch(body: z.infer<typeof actionSchema>, user: Account | null) {
  switch (body.action) {
    case 'login': {
      const { email, password } = z.object({ email: z.email().max(254), password: z.string().min(1).max(256) }).parse(body);
      if (!(await quota('login:' + email.toLowerCase(), 1, 12, 600_000))) fail('Too many sign-in attempts. Try again shortly.', 429);
      if (!(await login(email, password))) fail('Check your email and password.', 401);
      return { ok: true };
    }
    case 'logout':
      await logout();
      return { ok: true };
    case 'bank':
      owner(user);
      return readBank();
    case 'backup':
      owner(user);
      return exportBank(await readBank());
    case 'importPreview':
      owner(user);
      return importPreview(await readBank(), parseBank(body.backup));
    case 'importCommit': {
      owner(user);
      const backup = parseBank(body.backup);
      const duplicate = z.enum(['skip', 'copy']).parse(body.duplicate);
      return changeBank(bank => {
        const next = mergeBank(bank, backup, duplicate);
        if (next.questions.length > 400 || next.exams.length > 100) fail('This import would exceed the question bank capacity.');
        return { next, value: next };
      });
    }
    case 'saveQuestion': {
      owner(user);
      const { question, publish, base } = z.object({
        question: questionSchema, publish: z.boolean(), base: z.number().int().nonnegative(),
      }).parse(body);
      const issues = publish ? questionIssues(question) : {};
      if (Object.keys(issues).length) fail('Check the highlighted question fields.', 422, issues);
      return changeBank(bank => {
        const old = bank.questions.find(item => item.draft.id === question.id);
        if ((old?.updatedAt ?? 0) !== base) fail('This question changed in another tab. Reopen it before saving.', 409);
        if (old?.draft.type && old.draft.type !== question.type) fail('A saved question must keep its type.');
        if (old?.archived) fail('Restore this question before editing it.');
        if (!old && bank.questions.length >= 400) fail('The bank can contain up to 400 questions.');
        const value = {
          draft: question, published: publish ? question : old?.published ?? null, archived: false,
          revision: (old?.revision ?? 0) + (publish ? 1 : 0), updatedAt: Math.max(Date.now(), base + 1),
        };
        const questions = old ? bank.questions.map(item => item === old ? value : item) : [...bank.questions, value];
        return { next: { ...bank, questions }, value };
      });
    }
    case 'archiveQuestion': {
      owner(user);
      const { questionId: id, archived } = questionId.extend({ archived: z.boolean() }).parse(body);
      return changeBank(bank => {
        const old = findQuestion(bank.questions, id);
        const value = { ...old, archived, updatedAt: Math.max(old.updatedAt + 1, Date.now()) };
        return { next: { ...bank, questions: bank.questions.map(item => item === old ? value : item) }, value };
      });
    }
    case 'saveExam': {
      owner(user);
      const { exam, publish, base } = z.object({ exam: examSchema, publish: z.boolean(), base: z.number().int().nonnegative() }).parse(body);
      return changeBank(bank => {
        const old = bank.exams.find(item => item.draft.id === exam.id);
        if ((old?.updatedAt ?? 0) !== base) fail('This exam changed in another tab. Reopen it before saving.', 409);
        if (!old && bank.exams.length >= 100) fail('The bank can contain up to 100 exams.');
        const issues = publish ? examIssues(exam, bank.questions) : {};
        if (Object.keys(issues).length) fail('Check the highlighted exam fields.', 422, issues);
        const value = { draft: exam, published: publish ? exam : old?.published ?? null, updatedAt: Math.max(Date.now(), base + 1) };
        const exams = old ? bank.exams.map(item => item === old ? value : item) : [...bank.exams, value];
        return { next: { ...bank, exams }, value };
      });
    }
    case 'startAttempt': {
      const person = signedIn(user);
      const { id, examId, preview, previewExam } = z.object({ id: z.uuid(), examId: idSchema, preview: z.boolean(), previewExam: examSchema.optional() }).parse(body);
      if (preview) owner(user);
      const bank = await readBank();
      const record = bank.exams.find(item => item.draft.id === examId);
      const exam = (preview ? previewExam ?? record?.draft : record?.published) ?? fail('Exam not found.', 404);
      const issues = examIssues(exam, bank.questions);
      if (Object.keys(issues).length) fail('This exam needs an available question in each section.', 422, issues);
      return changeActivity(person.id, current => {
        const now = Date.now();
        const activity = settle(current, now);
        const existing = activity.attempts.find(attempt => attempt.id === id);
        if (existing) return { next: activity, value: attemptView(existing) };
        if (activity.attempts.filter(item => item.phase !== 'review').length >= 20) fail('Finish an in-progress attempt before starting another.', 409);
        const attempt = newAttempt(id, exam, bank.questions, now, preview);
        return { next: { ...activity, attempts: [...activity.attempts, attempt] }, value: attemptView(attempt) };
      });
    }
    case 'attempt': {
      const { id } = attemptId.parse(body);
      return attemptView(findAttempt(await settledActivity(signedIn(user).id), id));
    }
    case 'patchAttempt': {
      const data = patch.parse(body);
      return updateAttempt(signedIn(user), data.id, attempt => {
        const section = attempt.phase;
        if (section !== 'trace' && section !== 'coding') return attempt;
        const items = attempt.exam.items.filter(item => item.type === section);
        const id = data.questionId;
        if (!items.some(item => item.id === id)) return attempt;
        return {
          ...attempt,
          answers: data.answer !== undefined && section === 'trace' ? { ...attempt.answers, [id]: data.answer } : attempt.answers,
          drafts: data.draft !== undefined && section === 'coding' ? { ...attempt.drafts, [id]: data.draft } : attempt.drafts,
          inputs: data.stdin !== undefined && section === 'coding' ? { ...attempt.inputs, [id]: data.stdin } : attempt.inputs,
          flags: data.flagged !== undefined ? { ...attempt.flags, [id]: data.flagged } : attempt.flags,
          positions: data.position !== undefined && data.position < items.length ? { ...attempt.positions, [section]: data.position } : attempt.positions,
        };
      });
    }
    case 'submitSection': {
      const { id, section } = attemptId.extend({ section: z.enum(['trace', 'coding']) }).parse(body);
      return updateAttempt(signedIn(user), id, attempt => attempt.phase === section ? closeSection(attempt, Date.now(), false) : attempt);
    }
    case 'startCoding': {
      const { id } = attemptId.parse(body);
      return updateAttempt(signedIn(user), id, attempt => attempt.phase === 'handoff' ? {
        ...attempt, phase: 'coding', deadline: Date.now() + attempt.exam.codingMinutes * 60_000,
      } : attempt);
    }
    case 'rubric': {
      const { id, questionId: key, index, selected } = scorePatch.parse(body);
      return updateAttempt(signedIn(user), id, attempt => {
        if (attempt.phase !== 'review' || !attempt.questions[key]?.question.rubric[index]) return attempt;
        return { ...attempt, rubric: { ...attempt.rubric, [key + '-' + index]: selected } };
      });
    }
    case 'gradeAttempt': {
      const person = signedIn(user);
      const { id, questionId: key } = attemptId.merge(questionId).parse(body);
      const attempt = findAttempt(await settledActivity(person.id), id);
      const grade = attempt.grades[key];
      if (attempt.phase !== 'review' || !grade) fail('Submit the coding section first.', 409);
      if (grade.status !== 'pending') return attemptView(attempt);
      const { question } = attempt.questions[key];
      const job = await judgeJob(person.id, 'exam:' + id + ':' + key, question.samples.length + question.privateCases.length, async () => ({
        grade: await gradeCode(attempt.drafts[key], question, grade.max),
      }));
      if (job.status === 'limited') fail('Run quota reached. Retry grading in a minute.', 429);
      const result = job.output?.grade;
      if (!result) return attemptView(attempt);
      return updateAttempt(person, id, current => current.grades[key]?.status === 'pending'
        ? { ...current, grades: { ...current.grades, [key]: result } } : current);
    }
    case 'savePlayground': {
      const person = signedIn(user);
      const { source, stdin } = custom.parse(body);
      return changeActivity(person.id, activity => {
        const playground = { code: source, stdin };
        return { next: { ...activity, playground }, value: playground };
      });
    }
    case 'practiceSave':
    case 'practiceReset':
    case 'practiceHint':
    case 'practiceReveal':
    case 'practiceTrace': {
      const person = signedIn(user);
      const { questionId: id } = questionId.parse(body);
      const record = findQuestion((await readBank()).questions, id);
      const question = published(record);
      const revision = z.number().int().positive().optional().parse(body.revision);
      if (revision !== undefined && revision !== record.revision) fail('This question was updated. Reopen it to use the current revision.', 409);
      if (body.action === 'practiceReveal') return reveal(question);
      return changeActivity(person.id, activity => {
        const old = activity.practice[id];
        const current = old?.revision === record.revision ? old : freshPractice(record.revision);
        let entry = current;
        if (body.action === 'practiceSave') {
          const { draft, answer, stdin } = patch.omit({ id: true, questionId: true }).parse(body);
          entry = { ...current, ...(draft !== undefined ? { draft } : {}), ...(answer !== undefined ? { answer } : {}), ...(stdin !== undefined ? { stdin } : {}) };
        } else if (body.action === 'practiceReset') {
          entry = { ...current, draft: undefined, answer: undefined, stdin: undefined, hints: 0 };
        } else if (body.action === 'practiceHint') {
          entry = { ...current, hints: Math.min(question.hints.length, current.hints + (body.advance === true ? 1 : 0)) };
        } else {
          if (question.type !== 'trace') fail('This is a coding question.');
          const answer = ioSchema.parse(body.answer);
          entry = { ...current, answer, tries: current.tries + 1, result: matches(answer, question.expected, question.comparison) ? 'correct' : 'missed' };
        }
        return {
          next: { ...activity, practice: { ...activity.practice, [id]: entry } },
          value: { entry, hints: question.hints.slice(0, entry.hints), hintsLeft: question.hints.length > entry.hints },
        };
      });
    }
    case 'run': {
      const person = signedIn(user);
      const { source, stdin, jobId: token } = custom.merge(jobId).parse(body);
      const job = await judgeJob(person.id, 'run:' + token, 1, async () => ({ run: await runCode(source, stdin) }));
      if (job.status === 'limited') fail('Run quota reached. Try again in a minute.', 429);
      return { run: job.output?.run, running: job.status === 'running' };
    }
    case 'samples':
    case 'practiceGrade': {
      const person = signedIn(user);
      const { questionId: key, id, source, jobId: token } = questionId.merge(jobId).extend({ id: idSchema.optional(), source: sourceSchema }).parse(body);
      const practice = !id;
      const action = body.action;
      let question: Question;
      let revision = 0;
      if (id) {
        const attempt = findAttempt(await settledActivity(person.id), id);
        if (attempt.phase !== 'coding' || action !== 'samples') fail('Samples are available during practical coding.', 409);
        question = attempt.questions[key]?.question ?? fail('Question not in attempt.', 404);
      } else {
        const record = findQuestion((await readBank()).questions, key);
        question = published(record);
        revision = record.revision;
        if (body.revision !== record.revision) fail('This question was updated. Reopen it to use the current revision.', 409);
      }
      if (question.type !== 'coding') fail('This is a tracing question.');
      const grading = action === 'practiceGrade';
      const job = await judgeJob(person.id, [action, id ?? revision, key, token].join(':'), question.samples.length + (grading ? question.privateCases.length : 0), async () =>
        grading ? { grade: await gradeCode(source, question, question.points) } : { results: await checkCases(source, question.samples, question) },
      );
      if (job.status === 'limited') fail('Run quota reached. Try again in a minute.', 429);
      if (id && job.output?.results) {
        const results = job.output.results;
        await updateAttempt(person, id, attempt => attempt.phase === 'coding' ? { ...attempt, samples: { ...attempt.samples, [key]: results } } : attempt);
      }
      const grade = job.output?.grade;
      const entry = practice && grade && grade.status === 'graded' ? await changeActivity(person.id, activity => {
        const old = activity.practice[key];
        const current = old?.revision === revision ? old : freshPractice(revision);
        if (contains(current as unknown as Record<string, unknown>, 'lastJob') && (current as typeof current & { lastJob: string }).lastJob === token) {
          return { next: activity, value: current };
        }
        const next = {
          ...current, draft: current.draft ?? source, tries: current.tries + 1,
          result: grade.score === grade.max ? 'correct' as const : 'missed' as const, lastGrade: grade, lastJob: token,
        };
        return { next: { ...activity, practice: { ...activity.practice, [key]: next } }, value: next };
      }) : undefined;
      return { results: job.output?.results, grade, entry, running: job.status === 'running' };
    }
    case 'validateReference': {
      const person = owner(user);
      const { question, jobId: token } = z.object({ question: questionSchema }).merge(jobId).parse(body);
      if (question.type !== 'coding') fail('Use the snippet runner for tracing.');
      if (!question.solution.trim()) fail('Enter a reference solution.', 422, { solution: 'Enter a reference solution.' });
      const job = await judgeJob(person.id, 'validate:' + token, question.samples.length + question.privateCases.length, async () => ({
        results: await checkCases(question.solution, [...question.samples, ...question.privateCases], question),
      }));
      if (job.status === 'limited') fail('Run quota reached. Try again in a minute.', 429);
      return { results: job.output?.results, running: job.status === 'running' };
    }
    default: return fail('Unknown action.', 404);
  }
}

async function readBody(request: Request) {
  const limit = 4_500_000;
  if (!request.headers.get('content-type')?.startsWith('application/json')) fail('Send an application/json request.', 415);
  if (!request.body) return fail('Request body is missing.');
  if (Number(request.headers.get('content-length')) > limit) fail('The file or request is too large.', 413);
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let input = '';
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > limit) { await reader.cancel(); fail('The file or request is too large.', 413); }
    input += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(input + decoder.decode()); } catch { return fail('Invalid JSON.'); }
}

function errorResponse(error: unknown) {
  if (error instanceof RequestError) return respond({ error: error.message, fields: error.fields }, error.status);
  if (error instanceof z.ZodError) {
    const fields = Object.fromEntries(error.issues.map(issue => [issue.path.join('.'), issue.message]));
    return respond({ error: 'Check the supplied fields.', fields }, 422);
  }
  console.error('Workbench request failed', error);
  return respond({ error: 'The workbench could not finish this request. Try again.' }, 500);
}

export async function GET() {
  try { return respond(await bootstrap(await account())); } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin');
    if (request.headers.get('sec-fetch-site') === 'cross-site' ||
        (origin && new URL(origin).host !== request.headers.get('host') && origin !== process.env.WORKBENCH_ORIGIN)) {
      fail('Origin rejected.', 403);
    }
    const body = actionSchema.parse(await readBody(request));
    return respond(await dispatch(body, await account()));
  } catch (error) { return errorResponse(error); }
}
