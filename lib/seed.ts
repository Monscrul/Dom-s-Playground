import original from './original.json';
import { blankQuestion, type Bank, type Question, type TestCase } from './model';

const explanations = [
  'Fill the array once. Start the minimum and maximum at the first element, then compare the remaining readings. Count an element only when it exceeds the threshold.',
  'Place one pointer at each end. Swap the two pointed-to values, then move the pointers inward until they meet or cross.',
  'Reset the current run after a failing score. Update the best run only when the current run gets strictly longer, so the earliest run wins ties.',
];
const hidden = [
  [['3 2\n2 2 2', '2 2 0'], ['4 -9\n-6 -4 -9 -1', '-9 -1 3']],
  [['2\n-1000 1000', '1000 -1000'], ['6\n3 0 -2 8 8 7', '7 8 8 -2 0 3']],
  [['6 50\n50 51 0 99 100 40', '2 0'], ['1 100\n100', '1 0']],
];
const practiceHints = [
  ['Initialize both extremes from the same reading.', 'Check whether a reading can contribute when it equals the threshold.'],
  ['Keep a pointer at each end of the array.', 'After swapping, move each pointer by one element toward the other.'],
  ['Track the current streak separately from the best streak.', 'Update the best start only when the current streak grows longer than the previous best.'],
];
const traceHints = [
  'Track the caller’s variable separately from its copy inside the function.',
  'Check the if/else-if chain first, then evaluate the last if on its own.',
  'List the loop values that reach the addition.',
  'Use the updated value of the previous element at every step.',
  'Mark which variable p points to before each dereference.',
  'Only the pointer parameter can change the caller’s variable.',
  'Follow the cases until execution reaches a break.',
  'For each i, list the j values that make the sum even.',
  'Walk backward and write down each assignment before the final one.',
  'Translate p[1] and *(p - 1) into array indices.',
  'Record the running value after each call to step.',
  'Record the writes through sum as well as the returned count.',
];

export function seedBank(): Bank {
  const questions: Question[] = original.traces.map((item, index) => ({
    ...blankQuestion('trace', `trace-${index + 1}`),
    title: item.title, topics: [item.topic as Question['topics'][number]],
    difficulty: index < 5 ? 'Beginner' : 'Intermediate',
    prompt: 'What does this program print? Enter the output with each printed line on its own line.',
    code: item.code, expected: item.answer, explanation: item.why, hints: [traceHints[index]],
  }));
  original.practicals.forEach((item, index) => {
    const samples: TestCase[] = item.cases.map(([stdin, stdout]) => ({
      stdin, stdout: stdout + '\n', weight: 1, displayWithoutFinalNewline: true,
    }));
    questions.push({
      ...blankQuestion('coding', `coding-${index + 1}`),
      title: item.title, topicLabel: item.topic,
      topics: ['Functions', 'Iteration structures', '1-D arrays', ...(index !== 1 ? ['Selection structures' as const] : []), ...(index !== 0 ? ['Pointers' as const] : [])],
      difficulty: index === 2 ? 'Advanced' : 'Intermediate',
      prompt: item.task, constraints: item.rule, input: item.input, output: item.output,
      solution: item.solution, explanation: explanations[index], hints: practiceHints[index],
      points: item.rubric.reduce((total, [points]) => total + Number(points), 0),
      samples,
      privateCases: hidden[index].map(([stdin, stdout]) => ({ stdin, stdout: stdout + '\n', weight: 2 })),
      rubric: item.rubric.map(([points, label]) => ({ points: Number(points), label: String(label) })),
    });
  });
  const exam = {
    id: 'c-finals', title: 'C Finals Mock Exam', traceMinutes: 30, codingMinutes: 105,
    items: questions.map(({ id, points, type }) => ({ id, points, type })),
  };
  return {
    questions: questions.map(question => ({ draft: question, published: question, archived: false, revision: 1, updatedAt: 0 })),
    exams: [{ draft: exam, published: exam, updatedAt: 0 }],
  };
}
