import { blankQuestion, type Bank, type Question } from './model';

function question(number: string, title: string, details: Partial<Question>): Question {
  return {
    ...blankQuestion('trace', 'prefinal-pointers-' + number),
    title: 'Prefinal Pointers ' + number + ' · ' + title,
    topicLabel: 'CIS 1101 Prefinal · Pointers (Part 1)',
    topics: ['Pointers'],
    ...details,
  };
}

const matchingChoices = ['int &a;', 'int *a;', 'a', '*a', '&a', 'sizeof(a)', 'free', 'calloc', 'malloc'];
const matching = [
  ['Pointer declaration', 'Which expression declares a pointer a to an integer?', 'B'],
  ['Address of an integer', 'Which expression gives the memory address of integer variable a?', 'E'],
  ['Address stored in a pointer', 'Which expression gives the address of the variable pointed to by pointer a?', 'C'],
  ['Value at an address', 'Which expression gives the value stored at the address pointed to by pointer a?', 'D'],
  ['Allocate memory', 'Which standard library function allocates a block of memory without initializing it?', 'I'],
  ['Deallocate memory', 'Which standard library function releases dynamically allocated memory?', 'G'],
];

const reassignment = `#include <stdio.h>

int f(int *p, int *q)
{
    p = q;
    *p = 2;
    return *q;
}

int main(void)
{
    int i = 0, j = 1, k;
    k = f(&i, &j);
    if (j == k)
        printf("%d", k);
    return 0;
}`;

const questions = [
  question('1', 'Variable attributes', {
    prompt: 'Which of the following are attributes of a variable?',
    choices: ['Address', 'Size', 'Range', 'Data type', 'Value', 'Name'],
    multiple: true, expected: 'A D E F',
    explanation: 'The PDF marks address, data type, value, and name. Its note says some courses also list size as an attribute.',
  }),
  question('2', 'Uses of the asterisk', {
    prompt: 'What is the symbol * used for in pointer code?',
    choices: [
      'Declaring a pointer variable.',
      'Dereferencing a pointer to access the object it points to.',
      'Getting the address of the variable.',
      'Determining how much memory the pointed-to variable occupies.',
    ],
    multiple: true, expected: 'A B', points: 3,
    explanation: 'In a declaration, * declares a pointer. In an expression, unary * dereferences it. Unary & obtains an address, and sizeof gives a size in bytes.',
  }),
  question('3', 'Function arguments', {
    prompt: 'Which of the following argument forms can be passed to a function?',
    choices: ['Variable', 'A call to a function without a return value', 'Constant', 'A call to a function with a return value', 'C keywords', 'Mathematical or logical expression with one or more operators'],
    multiple: true, expected: 'A C D F', points: 4, topics: ['Functions', 'Pointers'],
    explanation: 'A variable, constant, value-returning call, or other expression can supply an argument when its type is appropriate for the parameter.',
  }),
  question('4', 'A pointer parameter', {
    prompt: 'Consider the function header void tripleInteger(int *n). Select all the correct statements.',
    choices: [
      'The formal parameter is a pointer variable holding the value of the variable being passed.',
      'To call the function with parameter x, write tripleInteger(int &x);',
      'The function does not have an implicit return.',
      'The function does not have an explicit return.',
      'The value of the actual argument is copied internally to the function.',
      'The function may change the value of its actual arguments when called.',
    ],
    multiple: true, expected: 'A D E F', points: 4,
    explanation: 'The PDF marks A, D, E, and F. In C, n receives a copy of the address passed to it. The function can change the caller’s integer through *n. A void function may reach the end of its body or use an explicit return statement, so the header alone does not establish D.',
  }),
  question('5', 'Valid calls with a pointer', {
    prompt: 'Given void func(int *A, int B), which calls are valid? Assume getNum() returns an int.',
    choices: [
      'int x = 10; func(&x, 10);',
      'func(&10, 20);',
      'int x = 10; func(&x, getNum());',
      'int x = 10; int *p = &x; func(p, *p);',
      'int x = 10; int *p = &x; func(p, x);',
      'int x = 10; int *p = &x; func(*p, x);',
    ],
    multiple: true, expected: 'A C D E', points: 4,
    explanation: 'The first argument must be an int pointer and the second an int. &10 is invalid because 10 is an integer constant, and *p supplies an int as the first argument.',
  }),
  question('6', 'Why C programs use pointers', {
    prompt: 'Which statements describe reasons to use pointers in C?\n\nI. They let functions share and modify local variables through their addresses.\nII. They let functions access large structures without copying the entire structure.\nIII. They enable linked data structures such as linked lists and binary trees.',
    choices: ['I and II', 'I and III', 'I and III', 'I, II, and III'], expected: 'D',
    explanation: 'All three are uses of pointers. The PDF lists “I and III” twice.',
  }),
  ...matching.map(([title, prompt, expected], index) => question(String(index + 7), title, {
    prompt, expected, choices: matchingChoices, points: 1,
  })),
  ...[
    ['What is the value of i after f() returns?', '0', 'Reassigning the local pointer p leaves i untouched.'],
    ['What is the value of j after f() returns?', '2', 'After p = q, both pointers point to j. The assignment *p = 2 writes to j.'],
    ['How many values are printed?', '1', 'f returns 2, so k equals j and printf runs once, printing 2.'],
  ].map(([prompt, expected, explanation], index) => question('13' + 'abc'[index], 'Reassigning a pointer', {
    prompt, code: reassignment, expected, explanation, answerLabel: 'Your answer',
  })),
  question('14', 'Swapping local pointer copies', {
    prompt: 'What does this program print?', expected: '2016', points: 4,
    code: `#include <stdio.h>

void mystery(int *ptra, int *ptrb)
{
    int *temp;
    temp = ptrb;
    ptrb = ptra;
    ptra = temp;
}

int main(void)
{
    int a = 2016, b = 0, c = 4, d = 42;
    mystery(&a, &b);
    if (a < c)
        mystery(&c, &a);
    mystery(&a, &d);
    printf("%d", a);
    return 0;
}`,
    explanation: 'mystery swaps its local pointer copies without writing through them. a stays 2016, so a < c is false and the middle call is skipped.',
  }),
  question('15', 'Swapping values through pointers', {
    prompt: 'What does this program print?', expected: '4 6 4', points: 5,
    code: `#include <stdio.h>

void swap1(int a, int b)
{
    int tmp;
    tmp = a; a = b; b = tmp;
}

void swap2(int *a, int *b)
{
    int tmp;
    tmp = *a; *a = *b; *b = tmp;
}

void swap3(int *a, int b)
{
    int tmp;
    tmp = *a, *a = b, b = tmp;
}

int main(void)
{
    int num1 = 3, num2 = 4, num3 = 6;
    if (num1 < num2) { swap1(num1, num2); }
    if (num2 < num3) { swap2(&num2, &num3); }
    if (num1 < num3) { swap3(&num1, num3); }
    printf("%d %d %d", num1, num2, num3);
    return 0;
}`,
    explanation: 'swap1 changes its local copies. swap2 writes through both pointers, making num2 = 6 and num3 = 4. Then 3 < 4, so swap3 writes 4 into num1 while num3 stays 4.',
  }),
];

export function addPrefinalPointers(bank: Bank): Bank {
  const ids = new Set(bank.questions.map(record => record.draft.id));
  const added = questions.filter(question => !ids.has(question.id));
  return added.length ? {
    ...bank,
    questions: [...bank.questions, ...added.map(question => ({
      draft: question, published: question, archived: false, revision: 1, updatedAt: 0,
    }))],
  } : bank;
}
