import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { examSchema, questionIssues, questionSchema, type Bank } from './model';

const recordSchema = z.object({
  draft: questionSchema,
  published: questionSchema.nullable(),
  archived: z.boolean(),
  revision: z.number().int().min(0).max(1_000_000),
  updatedAt: z.number().int().nonnegative(),
});
const examRecordSchema = z.object({ draft: examSchema, published: examSchema.nullable(), updatedAt: z.number().int().nonnegative() });
const backupSchema = z.object({
  version: z.literal(1),
  questions: z.array(recordSchema).max(400),
  exams: z.array(examRecordSchema).max(100),
}).superRefine((file, ctx) => {
  const checkDuplicates = (ids: string[], key: string) => {
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: [key], message: 'Duplicate IDs within a file are invalid.' });
  };
  checkDuplicates(file.questions.map(item => item.draft.id), 'questions');
  checkDuplicates(file.exams.map(item => item.draft.id), 'exams');
  file.questions.forEach((record, index) => {
    if (!record.published) return;
    if (record.published.type !== record.draft.type || record.published.id !== record.draft.id || record.revision < 1) {
      ctx.addIssue({ code: 'custom', path: ['questions', index, 'published'], message: 'Published record IDs, revisions, and types must agree.' });
    }
    for (const [key, message] of Object.entries(questionIssues(record.published))) {
      ctx.addIssue({ code: 'custom', path: ['questions', index, 'published', key], message });
    }
  });
  file.exams.forEach((record, index) => {
    if (record.published && (record.draft.id !== record.published.id ||
      !record.published.title.trim() || !record.published.items.some(item => item.type === 'trace') ||
      !record.published.items.some(item => item.type === 'coding') ||
      new Set(record.published.items.map(item => item.id)).size !== record.published.items.length)) {
      ctx.addIssue({ code: 'custom', path: ['exams', index, 'published'], message: 'A published exam needs a matching ID, a title, and a question in each section. Question IDs must be unique.' });
    }
  });
});

export const exportBank = (bank: Bank) => ({ version: 1 as const, ...bank });
export const parseBank = (data: unknown) => backupSchema.parse(data);

export function importPreview(bank: Bank, backup: Bank) {
  return {
    questions: backup.questions.map(item => ({
      id: item.draft.id, title: item.draft.title, duplicate: bank.questions.some(current => current.draft.id === item.draft.id),
    })),
    exams: backup.exams.map(item => ({
      id: item.draft.id, title: item.draft.title, duplicate: bank.exams.some(current => current.draft.id === item.draft.id),
    })),
  };
}

export function mergeBank(bank: Bank, backup: Bank, duplicate: 'skip' | 'copy') {
  const preview = importPreview(bank, backup);
  const ids = new Map<string, string>();
  const now = Date.now();
  const questions = backup.questions.flatMap((item, i) => {
    const existing = preview.questions[i].duplicate;
    const original = item.draft.id;
    if (existing && duplicate === 'skip') return [];
    const id = existing ? randomUUID() : original;
    ids.set(original, id);
    return [{ ...item, draft: { ...item.draft, id }, published: item.published && { ...item.published, id }, updatedAt: now }];
  });
  const exams = backup.exams.flatMap((item, i) => {
    const existing = preview.exams[i].duplicate;
    if (existing && duplicate === 'skip') return [];
    const id = existing ? randomUUID() : item.draft.id;
    const remap = (exam: Bank['exams'][number]['draft']) => ({
      ...exam, id, items: exam.items.map(item => ({ ...item, id: ids.get(item.id) ?? item.id })),
    });
    return [{ ...item, draft: remap(item.draft), published: item.published && remap(item.published), updatedAt: now }];
  });
  return { questions: [...bank.questions, ...questions], exams: [...bank.exams, ...exams] };
}
