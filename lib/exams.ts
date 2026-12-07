import 'server-only';
import {
  matches, type Activity, type Attempt, type AttemptSummary, type AttemptView,
  type Exam, type Grade, type PublicQuestion, type Question, type QuestionRecord, type Reveal,
} from './model';
import { changeActivity, dueAccounts, readActivity } from './store';

export function publicQuestion(question: Question, revision: number): PublicQuestion {
  const { privateCases, expected, solution, explanation, hints, ...visible } = question;
  return { ...visible, revision };
}

export const reveal = ({ expected, solution, explanation }: Question): Reveal => ({ expected, solution, explanation });

export function attemptView(attempt: Attempt): AttemptView {
  const { questions, ...rest } = attempt;
  return {
    ...rest,
    questions: Object.fromEntries(Object.entries(questions).flatMap(([id, { question, revision }]) => {
      if (attempt.phase === 'trace' && question.type === 'coding') return [];
      return [[id, { question: publicQuestion(question, revision), ...(attempt.phase === 'review' ? { reveal: reveal(question) } : {}) }]];
    })),
  };
}

export function summary(attempt: Attempt): AttemptSummary {
  return {
    id: attempt.id, title: attempt.exam.title, phase: attempt.phase, deadline: attempt.deadline,
    createdAt: attempt.createdAt, finishedAt: attempt.finishedAt, preview: attempt.preview,
    tracePoints: attempt.exam.items.filter(item => attempt.traceScores[item.id]).reduce((points, item) => points + item.points, 0),
    codingPoints: Object.values(attempt.grades).reduce((points, grade) => points + grade.score, 0),
    pending: Object.values(attempt.grades).some(grade => grade.status === 'pending'),
  };
}

export function newAttempt(id: string, exam: Exam, records: QuestionRecord[], now: number, preview: boolean): Attempt {
  const selected = records.filter(record => record.published && exam.items.some(item => item.id === record.draft.id));
  const questions = Object.fromEntries(selected.map(record => [record.draft.id, { question: record.published!, revision: record.revision }]));
  return {
    id, exam, questions, phase: 'trace', deadline: now + exam.traceMinutes * 60_000, createdAt: now, preview,
    answers: {}, drafts: {}, inputs: {}, flags: {}, positions: { trace: 0, coding: 0 }, traceScores: {},
    grades: {}, samples: {}, rubric: {}, expired: {}, submitted: {},
  };
}

export const unanswered = (max: number, total: number, pending: boolean, samples: Grade['samples'] = []): Grade => ({
  status: pending ? 'pending' : 'unanswered', score: 0, max, samples,
  privatePassed: 0, privateTotal: total, privateFailures: [],
});

export function closeSection(attempt: Attempt, now: number, expired: boolean): Attempt {
  const section = attempt.phase;
  if (section !== 'trace' && section !== 'coding') return attempt;
  const items = attempt.exam.items.filter(item => item.type === section);
  const submitted = { ...attempt.submitted, [section]: now };
  const expiredSections = { ...attempt.expired, [section]: expired };
  if (section === 'trace') {
    const traceScores = Object.fromEntries(items.map(({ id }) => {
      const { question } = attempt.questions[id];
      const answered = Object.hasOwn(attempt.answers, id);
      return [id, answered && matches(attempt.answers[id], question.expected, question.comparison)];
    }));
    return { ...attempt, traceScores, submitted, expired: expiredSections, deadline: null, phase: 'handoff' };
  }
  const grades = Object.fromEntries(items.map(({ id, points }) => {
    const { question } = attempt.questions[id];
    const source = attempt.drafts[id];
    return [id, unanswered(points, question.privateCases.length, Boolean(source?.trim() && source !== question.code), attempt.samples[id])];
  }));
  return { ...attempt, grades, submitted, expired: expiredSections, deadline: null, phase: 'review', finishedAt: now };
}

export function settle(activity: Activity, now: number) {
  if (!activity.attempts.some(item => item.deadline !== null && item.deadline <= now)) return activity;
  return {
    ...activity,
    attempts: activity.attempts.map(item => item.deadline !== null && item.deadline <= now ? closeSection(item, item.deadline, true) : item),
  };
}

export async function settledActivity(id: string, now = Date.now()) {
  const current = await readActivity(id);
  if (settle(current, now) === current) return current;
  return changeActivity(id, activity => {
    const next = settle(activity, Date.now());
    return { next, value: next };
  });
}

export async function sweepDeadlines() {
  const now = Date.now();
  const accounts = await dueAccounts(now);
  await Promise.all(accounts.map(id => settledActivity(id, now)));
  return accounts.length;
}
