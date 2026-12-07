import { z } from 'zod';

export const topics = ['Functions', 'Selection structures', 'Iteration structures', '1-D arrays', 'Pointers'] as const;
export const starter = '#include <stdio.h>\n\nint main(void) {\n    \n    return 0;\n}\n';
export const maxSource = 32_768;
export const maxIo = 8_192;

export const idSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
export const typeSchema = z.enum(['trace', 'coding']);
export const difficultySchema = z.enum(['Beginner', 'Intermediate', 'Advanced']);
export const comparisonSchema = z.enum(['exact', 'tokens', 'trace']);
export const pointsSchema = z.number().int().min(1).max(100);
export const sourceSchema = z.string().max(maxSource).refine(value => new TextEncoder().encode(value).length <= maxSource, 'C source exceeds 32 KB.');
export const ioSchema = z.string().max(maxIo).refine(value => new TextEncoder().encode(value).length <= maxIo, 'Input or output exceeds 8 KB.');
const prose = z.string().max(12000);
export const caseSchema = z.object({ stdin: ioSchema, stdout: ioSchema, weight: pointsSchema, displayWithoutFinalNewline: z.boolean().optional() });
export const rubricSchema = z.object({ label: z.string().max(1200), points: pointsSchema });
export const questionSchema = z.object({
  id: idSchema,
  type: typeSchema,
  title: z.string().max(120),
  topics: z.array(z.enum(topics)).max(topics.length),
  topicLabel: z.string().max(150).optional(),
  difficulty: difficultySchema,
  prompt: prose,
  code: sourceSchema,
  stdin: ioSchema,
  expected: ioSchema,
  choices: z.array(z.string().trim().min(1).max(1200)).min(2).max(26).optional(),
  multiple: z.boolean().optional(),
  answerLabel: z.string().max(80).optional(),
  input: prose,
  output: prose,
  constraints: prose,
  solution: sourceSchema,
  explanation: prose,
  hints: z.array(z.string().max(1800)).max(12),
  comparison: comparisonSchema,
  points: pointsSchema,
  samples: z.array(caseSchema).max(8),
  privateCases: z.array(caseSchema).max(16),
  rubric: z.array(rubricSchema).max(16),
});

export const examSchema = z.object({
  id: idSchema,
  title: z.string().max(120),
  traceMinutes: z.number().int().min(1).max(360),
  codingMinutes: z.number().int().min(1).max(360),
  items: z.array(z.object({ id: idSchema, type: typeSchema, points: pointsSchema })).max(50),
});

export type QuestionType = z.infer<typeof typeSchema>;
export type Comparison = z.infer<typeof comparisonSchema>;
export type Difficulty = z.infer<typeof difficultySchema>;
export type Question = z.infer<typeof questionSchema>;
export type TestCase = z.infer<typeof caseSchema>;
export type Exam = z.infer<typeof examSchema>;
export type QuestionRecord = { draft: Question; published: Question | null; archived: boolean; revision: number; updatedAt: number };
export type ExamRecord = { draft: Exam; published: Exam | null; updatedAt: number };
export type Bank = { questions: QuestionRecord[]; exams: ExamRecord[] };
export type PublicQuestion = Omit<Question, 'privateCases' | 'expected' | 'solution' | 'explanation' | 'hints'> & { revision: number };
export type Reveal = Pick<Question, 'expected' | 'solution' | 'explanation'>;
export type ExamSummary = Exam & { available: boolean };
export type Phase = 'trace' | 'handoff' | 'coding' | 'review';
export type RunStatus = 'ok' | 'compile_error' | 'runtime_error' | 'timeout' | 'output_limit' | 'unavailable';
export type RunResult = { status: RunStatus; stdout: string; stderr: string; diagnostics: string; durationMs: number };
export type SampleResult = RunResult & { input: string; expected: string; outcome: RunStatus | 'passed' | 'wrong_answer' };
export type Grade = {
  status: 'graded' | 'pending' | 'unanswered';
  score: number;
  max: number;
  samples: SampleResult[];
  privatePassed: number;
  privateTotal: number;
  privateFailures: string[];
};
export type Job = { id: string; key: string; state: 'running' | 'complete' | 'pending'; startedAt: number; grade?: Grade; results?: SampleResult[]; run?: RunResult };
export type Attempt = {
  id: string; exam: Exam; questions: Record<string, { question: Question; revision: number }>;
  phase: Phase; deadline: number | null; createdAt: number; finishedAt?: number; preview: boolean;
  answers: Record<string, string>; drafts: Record<string, string>; inputs: Record<string, string>;
  flags: Record<string, boolean>; positions: Record<QuestionType, number>;
  traceScores: Record<string, boolean>; grades: Record<string, Grade>; samples: Record<string, SampleResult[]>;
  rubric: Record<string, boolean>; expired: Partial<Record<QuestionType, boolean>>;
  submitted: Partial<Record<QuestionType, number>>;
};
export type AttemptView = Omit<Attempt, 'questions'> & { questions: Record<string, { question: PublicQuestion; reveal?: Reveal }> };
export type AttemptSummary = Pick<Attempt, 'id' | 'phase' | 'deadline' | 'createdAt' | 'finishedAt' | 'preview'> & { title: string; tracePoints: number; codingPoints: number; pending: boolean };
export type PracticeEntry = { revision: number; draft?: string; answer?: string; stdin?: string; tries: number; result?: 'correct' | 'missed'; lastGrade?: Grade; hints: number };
export type Activity = {
  attempts: Attempt[];
  practice: Record<string, PracticeEntry>;
  playground: { code: string; stdin: string };
};
export type Account = { id: string; email?: string; owner: boolean; guest: boolean };
export type Bootstrap = {
  account: Account | null; local: boolean; judge: boolean; questions: PublicQuestion[]; exams: ExamSummary[];
  attempts: AttemptSummary[]; practice: Record<string, PracticeEntry>;
  playground: Activity['playground'];
};

export const blankActivity = (): Activity => ({ attempts: [], practice: {}, playground: { code: starter, stdin: '' } });

export const freshPractice = (revision: number): PracticeEntry => ({ revision, tries: 0, hints: 0 });

export function blankQuestion(type: QuestionType, id: string): Question {
  return {
    id, type, title: '', topics: [], difficulty: 'Beginner', prompt: '', code: type === 'coding' ? starter : '',
    stdin: '', expected: '', input: '', output: '', constraints: '', solution: '', explanation: '',
    hints: [], comparison: type === 'trace' ? 'trace' : 'exact', points: type === 'trace' ? 2 : 10,
    samples: [], privateCases: [], rubric: [],
  };
}

export function questionIssues(question: Question): Record<string, string> {
  const issues: Record<string, string> = {};
  if (!question.title.trim()) issues.title = 'Enter a title.';
  if (!question.topics.length) issues.topics = 'Select at least one topic.';
  if (!question.prompt.trim()) issues.prompt = 'Enter a prompt.';
  if (question.choices) {
    const selected = question.expected.split(' ');
    const letters = question.choices.map((_, index) => choiceLetter(index));
    if (question.type !== 'trace') issues.choices = 'Answer choices require a tracing question.';
    if ((!question.multiple && selected.length !== 1) ||
      selected.some(letter => !letters.includes(letter)) ||
      selected.join(' ') !== letters.filter(letter => selected.includes(letter)).join(' ')) {
      issues.expected = 'Enter the correct choice letters in order, separated by spaces.';
    }
  }
  if (!question.choices && !question.code.trim()) issues.code = question.type === 'trace' ? 'Enter the C snippet.' : 'Enter starter code.';
  if (question.type === 'coding') {
    if (!question.input.trim()) issues.input = 'Describe the required input, or say “No input”.';
    if (!question.output.trim()) issues.output = 'Describe the expected output.';
    if (!question.solution.trim()) issues.solution = 'Enter the reference solution.';
    if (!question.samples.length) issues.samples = 'Add at least one sample.';
    if (question.comparison === 'trace') issues.comparison = 'Select exact or token comparison.';
    if (question.rubric.some(item => !item.label.trim())) issues.rubric = 'Describe each rubric item.';
  }
  return issues;
}

export function examIssues(exam: Exam, questions: QuestionRecord[]): Record<string, string> {
  const issues: Record<string, string> = {};
  if (!exam.title.trim()) issues.title = 'Enter an exam title.';
  if (!exam.items.some(item => item.type === 'trace')) issues.trace = 'Add at least one tracing question.';
  if (!exam.items.some(item => item.type === 'coding')) issues.coding = 'Add at least one coding question.';
  const usable = new Map(questions.filter(item => item.published && !item.archived).map(item => [item.draft.id, item.published?.type]));
  if (exam.items.some(item => usable.get(item.id) !== item.type)) issues.items = 'Publish or restore the unavailable questions.';
  if (new Set(exam.items.map(item => item.id)).size !== exam.items.length) issues.items = 'Use each question once.';
  return issues;
}

export const choiceLetter = (index: number) => String.fromCharCode(65 + index);

const lf = (value: string) => value.replace(/\r\n/g, '\n');
export function matches(actual: string, expected: string, mode: Comparison) {
  if (mode === 'tokens') return lf(actual).trim().split(/\s+/u).join(' ') === lf(expected).trim().split(/\s+/u).join(' ');
  if (mode === 'trace') return lf(actual).replace(/\n$/, '') === lf(expected).replace(/\n$/, '');
  return lf(actual) === lf(expected);
}

export const modeLabels: Record<Comparison, string> = {
  exact: 'Exact match, including spaces and the final newline. CRLF is treated as LF.',
  tokens: 'Token match. Extra whitespace is ignored.',
  trace: 'Spaces and line breaks are checked. One final newline is optional.',
};

export const statusLabels: Record<RunStatus | 'passed' | 'wrong_answer', string> = {
  ok: 'Run complete', compile_error: 'Compilation error', runtime_error: 'Runtime error', timeout: 'Time limit exceeded',
  output_limit: 'Output limit exceeded', unavailable: 'Judge unavailable', passed: 'Passed', wrong_answer: 'Wrong answer',
};
