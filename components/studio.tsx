'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  Archive, ArrowDown, ArrowLeft, ArrowUp, Braces, Check, ClipboardList, Copy, Download, Eye, FileUp,
  Pencil, Play, Plus, RotateCcw, Save, Search, Trash2,
} from 'lucide-react';
import {
  blankQuestion, matches, modeLabels, statusLabels, topics, type Bank, type Exam, type ExamRecord,
  type Question, type QuestionRecord, type QuestionType, type RunResult, type SampleResult, type TestCase,
} from '@/lib/model';
import { Editor } from './editor';
import { TraceAnswer } from './trace-answer';
import {
  api, ApiError, Badge, Busy, Confirm, download, errorText, ErrorNote, Head, Modal, Output, SampleResults, Select,
} from './shared';

type StudioProps = {
  route: string; go: (path: string) => void; onChange: () => Promise<unknown>; preview: (exam: Exam) => void;
};
type ImportPreview = { questions: { id: string; title: string; duplicate: boolean }[]; exams: { id: string; title: string; duplicate: boolean }[] };

export function Studio({ route, go, onChange, preview }: StudioProps) {
  const [bank, setBank] = useState<Bank>();
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [initialQuestion, setInitialQuestion] = useState<Question>();
  const parts = route.split('/');
  const examRoute = parts[1] === 'exams';
  useEffect(() => {
    let live = true;
    void api<Bank>('bank').then(value => { if (live) setBank(value); }).catch(error => { if (live) setError(errorText(error)); });
    return () => { live = false; };
  }, []);

  function saveQuestion(record: QuestionRecord) {
    setBank(current => current ? {
      ...current, questions: current.questions.some(item => item.draft.id === record.draft.id)
        ? current.questions.map(item => item.draft.id === record.draft.id ? record : item) : [...current.questions, record],
    } : current);
    void onChange();
  }
  function saveExam(record: ExamRecord) {
    setBank(current => current ? {
      ...current, exams: current.exams.some(item => item.draft.id === record.draft.id)
        ? current.exams.map(item => item.draft.id === record.draft.id ? record : item) : [...current.exams, record],
    } : current);
    void onChange();
  }

  const record = parts[1] === 'q' ? bank?.questions.find(item => item.draft.id === parts[2]) : undefined;
  const exam = examRoute && parts[2] !== 'new' ? bank?.exams.find(item => item.draft.id === parts[2]) : undefined;
  const editorRoute = parts[1] === 'new' || parts[1] === 'q' || (examRoute && Boolean(parts[2]));
  const openTransfer = async () => {
    setError('');
    try {
      const backup = await api('backup');
      download('c-finals-bank-v1.json', JSON.stringify(backup, null, 2), 'application/json');
    } catch (error) { setError(errorText(error)); }
  };

  return <>
    {!editorRoute && <Head title="Question Studio" detail="Manage the question bank and build your own mock exams.">
      <button className="button" onClick={() => setImporting(true)}><FileUp size={17} />Import backup</button>
      <button className="button" onClick={() => void openTransfer()}><Download size={17} />Export backup</button>
      <button className="button primary" onClick={() => {
        setInitialQuestion(undefined);
        go(examRoute ? 'studio/exams/new' : 'studio/new');
      }}><Plus size={17} />{examRoute ? 'New exam' : 'New question'}</button>
    </Head>}
    {!editorRoute && <nav className="tabs" aria-label="Studio sections">
      <a href="#studio" aria-current={!examRoute ? 'page' : undefined} className={!examRoute ? 'selected' : ''} onClick={event => { event.preventDefault(); go('studio'); }}><Braces size={16} />Questions</a>
      <a href="#studio/exams" aria-current={examRoute ? 'page' : undefined} className={examRoute ? 'selected' : ''} onClick={event => { event.preventDefault(); go('studio/exams'); }}><ClipboardList size={16} />Exam builder</a>
    </nav>}
    <ErrorNote message={error} />
    {!bank && !error && <Busy />}
    {bank && !editorRoute && (!examRoute ? <QuestionList records={bank.questions} go={go} changed={saveQuestion}
      duplicate={question => { setInitialQuestion({ ...question, id: crypto.randomUUID(), title: question.title + ' (copy)' }); go('studio/new'); }} />
      : <div className="bank-list">{bank.exams.map(item => <button key={item.draft.id} className="panel bank-row" onClick={() => go('studio/exams/' + item.draft.id)}>
        <span className="structure-icon"><ClipboardList size={18} /></span><div><strong>{item.draft.title || 'Untitled exam'}</strong><p className="muted">{item.draft.items.length} questions</p></div>
        <Badge tone={item.published ? 'green' : 'neutral'}>{item.published ? 'Published' : 'Draft'}</Badge><Pencil size={16} />
      </button>)}</div>)}
    {bank && editorRoute && !examRoute && (parts[1] === 'new' || record ? <QuestionEditor key={route} record={record} initial={initialQuestion} go={go} saved={saveQuestion} />
      : <><Head title="Question unavailable" /><button className="button" onClick={() => go('studio')}>Back to studio</button></>)}
    {bank && editorRoute && examRoute && (parts[2] === 'new' || exam ? <ExamEditor key={route} record={exam} bank={bank} go={go} saved={saveExam} preview={preview} />
      : <><Head title="Exam unavailable" /><button className="button" onClick={() => go('studio/exams')}>Back to exam builder</button></>)}
    {importing && <ImportDialog onClose={() => setImporting(false)} onCommit={value => { setBank(value); void onChange(); }} />}
  </>;
}

function recordStatus(item: QuestionRecord) {
  if (item.archived) return 'Archived';
  if (!item.published) return 'Draft';
  return JSON.stringify(item.draft) === JSON.stringify(item.published) ? 'Published' : 'Unpublished edits';
}

function QuestionList({ records, go, changed, duplicate }: {
  records: QuestionRecord[]; go: StudioProps['go']; changed: (value: QuestionRecord) => void; duplicate: (question: Question) => void;
}) {
  const [search, setSearch] = useState('');
  const [topic, setTopic] = useState('');
  const [type, setType] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [status, setStatus] = useState('');
  const [archive, setArchive] = useState<QuestionRecord>();
  const [error, setError] = useState('');
  const items = records.filter(item => {
    const q = item.draft;
    return (!search || q.title.toLowerCase().includes(search.toLowerCase())) && (!topic || q.topics.some(value => value === topic)) &&
      (!type || q.type === type) && (!difficulty || q.difficulty === difficulty) && (!status || recordStatus(item) === status);
  });
  async function setArchiveState(item: QuestionRecord, archived: boolean) {
    setError('');
    try { changed(await api<QuestionRecord>('archiveQuestion', { questionId: item.draft.id, archived })); }
    catch (error) { setError(errorText(error)); }
  }
  return <>
    <div className="panel filter-bar">
      <label className="search-field"><Search size={18} /><input type="search" aria-label="Search Studio questions" placeholder="Search questions" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <Select label="Type" value={type} onChange={setType}><option value="">All types</option><option value="trace">Tracing</option><option value="coding">Coding</option></Select>
      <Select label="Topic" value={topic} onChange={setTopic}><option value="">All topics</option>{topics.map(item => <option key={item}>{item}</option>)}</Select>
      <Select label="Difficulty" value={difficulty} onChange={setDifficulty}><option value="">All levels</option>{['Beginner', 'Intermediate', 'Advanced'].map(item => <option key={item}>{item}</option>)}</Select>
      <Select label="Status" value={status} onChange={setStatus}><option value="">Any status</option>{['Draft', 'Published', 'Unpublished edits', 'Archived'].map(item => <option key={item}>{item}</option>)}</Select>
    </div>
    <ErrorNote message={error} />
    <div className="section-row"><h2>Questions</h2><span className="muted">{items.length} of {records.length}</span></div>
    <div className="bank-list">{items.map(item => {
      const q = item.draft;
      const status = recordStatus(item);
      return <article className="panel studio-row" key={q.id}>
        <div><button className="row-title" onClick={() => go('studio/q/' + q.id)}>{q.title || 'Untitled question'}</button>
          <p className="muted">{q.type === 'trace' ? 'Tracing' : 'Coding'}{q.topics.length ? ' · ' + (q.topicLabel ?? q.topics.join(' · ')) : ''}</p></div>
        <Badge tone={status === 'Published' ? 'green' : status === 'Unpublished edits' ? 'amber' : 'neutral'}>{status}</Badge>
        <div className="button-row">
          <button className="icon-button" aria-label={'Edit ' + q.title} title="Edit" onClick={() => go('studio/q/' + q.id)}><Pencil size={16} /></button>
          <button className="icon-button" aria-label={'Duplicate ' + q.title} title="Duplicate" onClick={() => duplicate(q)}><Copy size={16} /></button>
          <button className="icon-button" aria-label={(item.archived ? 'Restore ' : 'Archive ') + q.title} title={item.archived ? 'Restore' : 'Archive'}
            onClick={() => item.archived ? void setArchiveState(item, false) : setArchive(item)}>{item.archived ? <RotateCcw size={16} /> : <Archive size={16} />}</button>
        </div>
      </article>;
    })}</div>
    {!items.length && <div className="panel empty">No questions match these filters.</div>}
    {archive && <Confirm title="Archive this question?" detail="It will be removed from practice and new exams that use it will be unavailable. Saved attempt snapshots stay available."
      label="Archive question" onClose={() => setArchive(undefined)} onConfirm={() => void setArchiveState(archive, true)} />}
  </>;
}

function readDraft<T>(key: string, base: number, value: T): T {
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null') as { base: number; value: T } | null;
    return cached?.base === base ? cached.value : value;
  } catch { return value; }
}
function cacheDraft<T>(key: string, base: number, value: T) {
  try { localStorage.setItem(key, JSON.stringify({ base, value })); } catch { /* The draft can still be saved to the server. */ }
}
function dropDraft(key: string) {
  try { localStorage.removeItem(key); } catch { /* Browser storage may be unavailable. */ }
}
function moveItem<T>(items: T[], from: number, to: number) {
  if (to < 0 || to >= items.length) return items;
  const next = items.slice();
  const [value] = next.splice(from, 1);
  next.splice(to, 0, value);
  return next;
}

type Errors = Record<string, string>;
function fieldErrors(error: unknown, prefix: string): Errors {
  if (!(error instanceof ApiError)) return {};
  return Object.fromEntries(Object.entries(error.fields).map(([key, value]) => [key.startsWith(prefix + '.') ? key.slice(prefix.length + 1) : key, value]));
}
function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  const id = useId();
  return <label className={'field' + (error ? ' invalid' : '')}><span>{label}</span>{children}{error && <small role="alert" id={id}>{error}</small>}</label>;
}
function FormHelp({ issues, names }: { issues: Errors; names: string[] }) {
  const matching = Object.entries(issues).filter(([path]) => names.some(name => path === name || path.startsWith(name + '.')));
  return <>{matching.map(([path, message]) => <p className="field-error" role="alert" key={path}>{message}</p>)}</>;
}

function QuestionEditor({ record, initial, go, saved }: {
  record?: QuestionRecord; initial?: Question; go: StudioProps['go']; saved: (value: QuestionRecord) => void;
}) {
  const storageKey = 'cw-studio:q:' + (record?.draft.id ?? 'new');
  const [base, setBase] = useState(record?.updatedAt ?? 0);
  const [item, setItem] = useState(() => initial ?? readDraft(storageKey, base, record?.draft ?? blankQuestion('trace', crypto.randomUUID())));
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(false);
  const [previewAnswer, setPreviewAnswer] = useState('');
  const [test, setTest] = useState<RunResult>();
  const [validation, setValidation] = useState<SampleResult[]>();
  const locked = Boolean(record?.archived);

  function update(patch: Partial<Question>) {
    const value = { ...item, ...patch };
    setItem(value);
    cacheDraft(storageKey, base, value);
    setNotice('');
    setErrors(current => Object.fromEntries(Object.entries(current).filter(([key]) => !Object.keys(patch).includes(key.split('.')[0]))));
  }

  async function save(publish: boolean) {
    if (busy || locked) return;
    setBusy(publish ? 'publish' : 'save'); setError(''); setErrors({});
    try {
      const next = await api<QuestionRecord>('saveQuestion', { question: item, publish, base });
      dropDraft(storageKey);
      setBase(next.updatedAt);
      setNotice(publish ? 'Question published.' : 'Draft saved.');
      saved(next);
      if (!record) go('studio/q/' + item.id);
    } catch (error) { setError(errorText(error)); setErrors(fieldErrors(error, 'question')); }
    finally { setBusy(''); }
  }

  async function check() {
    if (busy) return;
    setBusy('check'); setError(''); setTest(undefined); setValidation(undefined);
    try {
      if (item.type === 'trace') {
        const { run } = await api<{ run?: RunResult }>('run', { source: item.code, stdin: item.stdin, jobId: crypto.randomUUID() });
        setTest(run);
      } else {
        const { results } = await api<{ results?: SampleResult[] }>('validateReference', { question: item, jobId: crypto.randomUUID() });
        setValidation(results);
      }
    } catch (error) { setError(errorText(error)); setErrors(fieldErrors(error, 'question')); }
    finally { setBusy(''); }
  }

  const editor = (label: string, key: 'code' | 'solution') => <div className="stack narrow"><h3>{label}</h3>
    <Editor code={item[key]} onChange={value => update({ [key]: value })} label={label} readOnly={locked} compact /><FormHelp issues={errors} names={[key]} /></div>;

  return <>
    <button className="text-button back" onClick={() => go('studio')}><ArrowLeft size={16} />Questions</button>
    <Head title={record ? item.title || 'Untitled question' : 'New question'} detail={record ? (item.type === 'trace' ? 'Tracing question' : 'Coding question') : 'Create a tracing question or a coding problem.'}>
      <button className="button" onClick={() => { setPreviewAnswer(''); setPreview(true); }}><Eye size={17} />Preview</button>
      <button className="button" disabled={locked || Boolean(busy)} onClick={() => void save(false)}><Save size={16} />{busy === 'save' ? 'Saving…' : 'Save draft'}</button>
      <button className="button primary" disabled={locked || Boolean(busy)} onClick={() => void save(true)}><Check size={17} />{busy === 'publish' ? 'Publishing…' : 'Publish'}</button>
    </Head>
    {locked && <div className="notice"><span>This question is archived. Restore it from the question list to make edits.</span></div>}
    <ErrorNote message={error} />{notice && <div className="notice success" role="status"><Check size={16} />{notice}</div>}
    <section className="panel pad stack">
      <h2>Question details</h2>
      <div className="form-grid">
        <Field label="Title" error={errors.title}><input value={item.title} disabled={locked} onChange={event => update({ title: event.target.value })} maxLength={120} /></Field>
        <Field label="Type"><select value={item.type} disabled={Boolean(record) || locked} onChange={event => {
          const type = event.target.value as QuestionType;
          const blank = blankQuestion(type, item.id);
          update({ type, comparison: blank.comparison, points: blank.points, ...(!item.code ? { code: blank.code } : {}) });
        }}><option value="trace">Tracing</option><option value="coding">Coding</option></select></Field>
        <Field label="Difficulty"><select value={item.difficulty} disabled={locked} onChange={event => update({ difficulty: event.target.value as Question['difficulty'] })}>
          {['Beginner', 'Intermediate', 'Advanced'].map(option => <option key={option}>{option}</option>)}</select></Field>
        <Field label="Points" error={errors.points}><input type="number" min={1} max={100} value={Number.isNaN(item.points) ? '' : item.points} disabled={locked}
          onChange={event => update({ points: event.target.valueAsNumber })} /></Field>
      </div>
      <fieldset className="topic-picker"><legend>Topics</legend><div className="topic-chips">{topics.map(topic => <label className="check" key={topic}><input type="checkbox" disabled={locked}
        checked={item.topics.includes(topic)} onChange={event => update({ topicLabel: undefined, topics: event.target.checked ? [...item.topics, topic] : item.topics.filter(value => value !== topic) })} />{topic}</label>)}</div></fieldset>
      <FormHelp issues={errors} names={['topics']} />
      <Field label={item.type === 'trace' ? 'Prompt' : 'Problem statement'} error={errors.prompt}><textarea rows={4} value={item.prompt} disabled={locked} onChange={event => update({ prompt: event.target.value })} /></Field>
      {item.type === 'coding' && <div className="equal-grid">
        <Field label="Input format" error={errors.input}><textarea rows={3} value={item.input} disabled={locked} onChange={event => update({ input: event.target.value })} /></Field>
        <Field label="Output format" error={errors.output}><textarea rows={3} value={item.output} disabled={locked} onChange={event => update({ output: event.target.value })} /></Field>
      </div>}
      {item.type === 'coding' && <Field label="Constraints" error={errors.constraints}><textarea rows={3} value={item.constraints} disabled={locked} onChange={event => update({ constraints: event.target.value })} /></Field>}
    </section>
    <section className="panel pad stack">
      {item.choices ? <>
        <Field label="Choices, one per line" error={errors.choices}><textarea rows={item.choices.length} value={item.choices.join('\n')}
          disabled={locked} onChange={event => update({ choices: event.target.value.split('\n') })} /></Field>
        <label className="check"><input type="checkbox" checked={Boolean(item.multiple)} disabled={locked}
          onChange={event => update({ multiple: event.target.checked })} />Allow multiple selections</label>
        <Field label="Correct choice letters" error={errors.expected}><input value={item.expected}
          disabled={locked} onChange={event => update({ expected: event.target.value })} /></Field>
      </> : <>
      {editor(item.type === 'trace' ? 'C snippet' : 'Starter code', 'code')}
      {item.type === 'trace' ? <div className="equal-grid">
        <Field label="Snippet stdin (optional)" error={errors.stdin}><textarea className="mono" rows={4} value={item.stdin} disabled={locked} onChange={event => update({ stdin: event.target.value })} /></Field>
        <Field label={item.answerLabel ? "Correct answer" : "Expected output"} error={errors.expected}><textarea className="mono" rows={4} value={item.expected} disabled={locked} onChange={event => update({ expected: event.target.value })} /></Field>
      </div> : editor('Reference solution', 'solution')}
      <Field label={item.answerLabel ? "Answer comparison" : "Output comparison"} error={errors.comparison}><select value={item.comparison} disabled={locked} onChange={event => update({ comparison: event.target.value as Question['comparison'] })}>
        {item.type === 'trace' && <option value="trace">Exact with optional final newline</option>}<option value="exact">Exact</option><option value="tokens">Tokens</option></select></Field>
      {!item.answerLabel && <p className="muted small-text">{modeLabels[item.comparison]}</p>}
      {item.type === 'trace' && !item.answerLabel && <button className="button" disabled={Boolean(busy) || !item.code} onClick={() => void check()}><Play size={16} />{busy === 'check' ? 'Running…' : 'Run snippet'}</button>}
      {test && item.type === 'trace' && <div className="stack">
        <div className="section-row"><Badge tone={test.status === 'ok' && matches(test.stdout, item.expected, item.comparison) ? 'green' : 'amber'}>
          {test.status !== 'ok' ? statusLabels[test.status] : matches(test.stdout, item.expected, item.comparison) ? 'Output matches' : 'Output differs'}</Badge>
          <button className="button small" disabled={locked || test.status !== 'ok'} onClick={() => update({ expected: test.stdout })}>Accept actual output</button></div>
        <div className="equal-grid"><Output label="Expected output" text={item.expected} /><Output label="Actual stdout" text={test.stdout} /></div>
        {test.stderr && <Output label="stderr" text={test.stderr} />}{test.diagnostics && <Output label="Compiler diagnostics" text={test.diagnostics} />}
      </div>}
      </>}
    </section>
    {item.type === 'coding' && <section className="panel pad stack">
      <div className="section-row"><h2>Test cases</h2><button className="button" disabled={Boolean(busy) || !item.samples.length && !item.privateCases.length} onClick={() => void check()}>
        <Play size={16} />{busy === 'check' ? 'Validating…' : 'Validate reference solution'}</button></div>
      <CaseEditor label="Sample cases" values={item.samples} limit={8} locked={locked} onChange={samples => update({ samples })} />
      <CaseEditor label="Private cases" values={item.privateCases} limit={16} locked={locked} onChange={privateCases => update({ privateCases })} />
      <FormHelp issues={errors} names={['samples', 'privateCases']} />
      {validation && <SampleResults results={validation} sampleCount={item.samples.length} />}
    </section>}
    <section className="panel pad stack">
      <div className="section-row"><h2>Hints and explanation</h2><button className="button small" disabled={locked || item.hints.length >= 12} onClick={() => update({ hints: [...item.hints, ''] })}><Plus size={16} />Add hint</button></div>
      {item.hints.map((hint, index) => <div className="form-row" key={index}><Field label={'Hint ' + (index + 1)}>
        <textarea value={hint} rows={2} disabled={locked} onChange={event => update({ hints: item.hints.map((text, i) => i === index ? event.target.value : text) })} /></Field>
        <button className="icon-button" disabled={locked} aria-label={'Remove hint ' + (index + 1)} onClick={() => update({ hints: item.hints.filter((_, i) => i !== index) })}><Trash2 size={16} /></button></div>)}
      <Field label="Explanation" error={errors.explanation}><textarea rows={4} value={item.explanation} disabled={locked} onChange={event => update({ explanation: event.target.value })} /></Field>
      <FormHelp issues={errors} names={['hints']} />
    </section>
    {item.type === 'coding' && <section className="panel pad stack">
      <div className="section-row"><h2>Manual rubric</h2><button className="button small" disabled={locked || item.rubric.length >= 16}
        onClick={() => update({ rubric: [...item.rubric, { label: '', points: 1 }] })}><Plus size={16} />Add rubric item</button></div>
      {item.rubric.map((row, index) => <div className="form-row rubric-form" key={index}><Field label={'Criterion ' + (index + 1)}>
        <input value={row.label} disabled={locked} onChange={event => update({ rubric: item.rubric.map((rule, i) => i === index ? { ...rule, label: event.target.value } : rule) })} /></Field>
        <Field label="Points"><input type="number" min={1} max={100} value={Number.isNaN(row.points) ? '' : row.points} disabled={locked}
          onChange={event => update({ rubric: item.rubric.map((rule, i) => i === index ? { ...rule, points: event.target.valueAsNumber } : rule) })} /></Field>
        <button className="icon-button" disabled={locked} aria-label={'Remove rubric item ' + (index + 1)} onClick={() => update({ rubric: item.rubric.filter((_, i) => i !== index) })}><Trash2 size={16} /></button></div>)}
      <FormHelp issues={errors} names={['rubric']} />
    </section>}
    {preview && <Modal title={item.title || 'Question preview'} onClose={() => setPreview(false)}><div className="stack">
      <Badge tone="blue">{item.points} points</Badge><p className="preserve">{item.prompt}</p>
      {item.type === 'trace' ? <>
        {item.code && <Editor code={item.code} label="Preview of C snippet" readOnly compact />}
        {item.stdin && <Output label="stdin" text={item.stdin} />}
        <TraceAnswer question={item} answer={previewAnswer} rows={3} onChange={setPreviewAnswer} />
      </> : <><p className="rule preserve">{item.constraints}</p><p className="preserve">{item.input}</p><p className="preserve">{item.output}</p>
        {item.samples.map((example, i) => <details className="sample" key={i} open={i === 0}><summary>Sample {i + 1}</summary><div className="sample-inside equal-grid">
          <Output label="stdin" text={example.stdin} /><Output label="Expected stdout" text={example.displayWithoutFinalNewline ? example.stdout.replace(/\n$/, '') : example.stdout} />
        </div></details>)}
        <Editor code={item.code} label="Preview of starter code" readOnly compact />
      </>}
    </div></Modal>}
  </>;
}

function CaseEditor({ label, values, limit, locked, onChange }: {
  label: string; values: TestCase[]; limit: number; locked: boolean; onChange: (values: TestCase[]) => void;
}) {
  const name = label === 'Sample cases' ? 'Sample' : 'Private case';
  const [remove, setRemove] = useState<number>();
  function patch(index: number, value: Partial<TestCase>) {
    onChange(values.map((old, i) => i === index ? { ...old, ...value } : old));
  }
  return <div className="stack narrow">
    <div className="section-row"><h3>{label}</h3><button className="button small" disabled={locked || values.length === limit}
      onClick={() => onChange([...values, { stdin: '', stdout: '', weight: 1 }])}><Plus size={16} />Add {name.toLowerCase()}</button></div>
    {values.map((example, index) => <details className="sample" key={index} open={index === values.length - 1}>
      <summary>{name} {index + 1}<span className="muted">Weight {example.weight}</span></summary>
      <div className="sample-inside stack">
        <div className="equal-grid">
          <Field label={name + ' ' + (index + 1) + ' stdin'}><textarea className="mono" rows={3} value={example.stdin} disabled={locked} onChange={event => patch(index, { stdin: event.target.value })} /></Field>
          <Field label={name + ' ' + (index + 1) + ' expected stdout'}><textarea className="mono" rows={3} value={example.stdout} disabled={locked}
            onChange={event => patch(index, { stdout: event.target.value, displayWithoutFinalNewline: undefined })} /></Field>
        </div>
        <div className="section-row"><Field label="Case weight"><input type="number" min={1} max={100} value={Number.isNaN(example.weight) ? '' : example.weight} disabled={locked} onChange={event => patch(index, { weight: event.target.valueAsNumber })} /></Field>
          <div className="button-row"><button className="icon-button" disabled={locked || index === 0} aria-label={'Move ' + name + ' ' + (index + 1) + ' up'} onClick={() => onChange(moveItem(values, index, index - 1))}><ArrowUp size={16} /></button>
            <button className="icon-button" disabled={locked || index === values.length - 1} aria-label={'Move ' + name + ' ' + (index + 1) + ' down'} onClick={() => onChange(moveItem(values, index, index + 1))}><ArrowDown size={16} /></button>
            <button className="icon-button" disabled={locked} aria-label={'Remove ' + name + ' ' + (index + 1)} onClick={() => setRemove(index)}><Trash2 size={16} /></button></div></div>
      </div></details>)}
    {remove !== undefined && <Confirm title={'Remove ' + name.toLowerCase() + '?'} detail="This case will be removed from the draft. Publish the draft to apply the change to new attempts."
      label="Remove case" onClose={() => setRemove(undefined)} onConfirm={() => onChange(values.filter((_, i) => i !== remove))} />}
  </div>;
}

function ExamEditor({ record, bank, go, saved, preview }: {
  record?: ExamRecord; bank: Bank; go: StudioProps['go']; saved: (value: ExamRecord) => void; preview: StudioProps['preview'];
}) {
  const storageKey = 'cw-studio:exam:' + (record?.draft.id ?? 'new');
  const [base, setBase] = useState(record?.updatedAt ?? 0);
  const [exam, setExam] = useState(() => readDraft<Exam>(storageKey, base, record?.draft ?? {
    id: crypto.randomUUID(), title: '', traceMinutes: 30, codingMinutes: 105, items: [],
  }));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState('');
  const [choice, setChoice] = useState('');
  const addable = bank.questions.filter(item => item.published && !item.archived && !exam.items.some(question => question.id === item.draft.id));
  const [remove, setRemove] = useState<Exam['items'][number]>();

  function update(patch: Partial<Exam>) {
    const value = { ...exam, ...patch };
    setExam(value);
    cacheDraft(storageKey, base, value);
    setNotice('');
    setErrors(current => Object.fromEntries(Object.entries(current).filter(([key]) => !Object.keys(patch).includes(key.split('.')[0]))));
  }
  async function save(publish: boolean) {
    if (busy) return;
    setBusy(publish ? 'publish' : 'save'); setError(''); setErrors({});
    try {
      const next = await api<ExamRecord>('saveExam', { exam, publish, base });
      dropDraft(storageKey);
      setBase(next.updatedAt);
      setNotice(publish ? 'Exam published.' : 'Exam draft saved.');
      saved(next);
      if (!record) go('studio/exams/' + exam.id);
    } catch (error) { setError(errorText(error)); setErrors(fieldErrors(error, 'exam')); }
    finally { setBusy(''); }
  }
  function add() {
    const question = addable.find(item => item.draft.id === choice)?.published;
    if (!question || exam.items.length >= 50) return;
    update({ items: [...exam.items, { id: question.id, type: question.type, points: question.points }] });
    setChoice('');
  }

  function reorder(type: QuestionType, from: number, to: number) {
    const items = moveItem(exam.items.filter(item => item.type === type), from, to);
    let i = 0;
    update({ items: exam.items.map(item => item.type === type ? items[i++] : item) });
  }

  return <>
    <button className="text-button back" onClick={() => go('studio/exams')}><ArrowLeft size={16} />Exam builder</button>
    <Head title={record ? exam.title || 'Untitled exam' : 'New exam'} detail="Choose the questions, duration, and points for each section.">
      <button className="button" onClick={() => preview(exam)}><Eye size={16} />Preview as student</button>
      <button className="button" disabled={Boolean(busy)} onClick={() => void save(false)}><Save size={16} />{busy === 'save' ? 'Saving…' : 'Save draft'}</button>
      <button className="button primary" disabled={Boolean(busy)} onClick={() => void save(true)}><Check size={16} />{busy === 'publish' ? 'Publishing…' : 'Publish exam'}</button>
    </Head>
    <ErrorNote message={error} />{notice && <div className="notice success" role="status">{notice}</div>}
    <div className="panel pad stack">
      <Field label="Exam title" error={errors.title}><input value={exam.title} maxLength={120} onChange={event => update({ title: event.target.value })} /></Field>
      <div className="equal-grid">
        <Field label="Tracing duration (minutes)" error={errors.traceMinutes}><input type="number" min={1} max={360}
          value={Number.isNaN(exam.traceMinutes) ? '' : exam.traceMinutes} onChange={event => update({ traceMinutes: event.target.valueAsNumber })} /></Field>
        <Field label="Coding duration (minutes)" error={errors.codingMinutes}><input type="number" min={1} max={360}
          value={Number.isNaN(exam.codingMinutes) ? '' : exam.codingMinutes} onChange={event => update({ codingMinutes: event.target.valueAsNumber })} /></Field>
      </div>
      <div className="form-row"><Field label="Published question"><select value={choice} onChange={event => setChoice(event.target.value)}>
        <option value="">Select a question</option>{addable.map(item => <option key={item.draft.id} value={item.draft.id}>
          {item.published!.title} ({item.published!.type === 'trace' ? 'Tracing' : 'Coding'})
        </option>)}</select></Field><button className="button" disabled={!choice || exam.items.length >= 50} onClick={add}><Plus size={16} />Add question</button></div>
      <FormHelp issues={errors} names={['items']} />
    </div>
    {(['trace', 'coding'] as const).map(type => {
      const rows = exam.items.filter(item => item.type === type);
      return <section className="panel pad stack" key={type}>
        <div className="section-row"><h2>{type === 'trace' ? 'Code tracing' : 'Practical coding'}</h2><Badge>{rows.length} questions · {rows.reduce((sum, item) => sum + (item.points || 0), 0)} pts</Badge></div>
        <FormHelp issues={errors} names={[type]} />
        {!rows.length && <p className="muted">Add a published {type === 'trace' ? 'tracing' : 'coding'} question.</p>}
        {rows.map((item, index) => {
          const question = bank.questions.find(value => value.draft.id === item.id);
          return <div className="exam-builder-row" key={item.id}><div><strong>{question?.published?.title ?? question?.draft.title ?? item.id}</strong>
            {(!question?.published || question.archived) && <p className="muted">Unavailable to students</p>}</div>
            <Field label="Points"><input type="number" min={1} max={100} value={Number.isNaN(item.points) ? '' : item.points}
              onChange={event => update({ items: exam.items.map(value => value.id === item.id ? { ...value, points: event.target.valueAsNumber } : value) })} /></Field>
            <div className="button-row"><button className="icon-button" disabled={index === 0} aria-label="Move question up" onClick={() => reorder(type, index, index - 1)}><ArrowUp size={16} /></button>
            <button className="icon-button" disabled={index === rows.length - 1} aria-label="Move question down" onClick={() => reorder(type, index, index + 1)}><ArrowDown size={16} /></button>
            <button className="icon-button" aria-label="Remove question" onClick={() => setRemove(item)}><Trash2 size={16} /></button></div>
          </div>;
        })}
      </section>;
    })}
    {remove && <Confirm title="Remove this question from the exam?" detail="This updates the draft exam. Existing attempts keep their original questions." label="Remove question"
      onClose={() => setRemove(undefined)} onConfirm={() => update({ items: exam.items.filter(item => item.id !== remove.id) })} />}
  </>;
}

function ImportDialog({ onClose, onCommit }: { onClose: () => void; onCommit: (bank: Bank) => void }) {
  const [backup, setBackup] = useState<unknown>();
  const [preview, setPreview] = useState<ImportPreview>();
  const [duplicate, setDuplicate] = useState('skip');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<Errors>({});
  const input = useRef<HTMLInputElement>(null);

  async function read(file?: File) {
    setPreview(undefined);
    setBackup(undefined);
    setError('');
    setIssues({});
    if (!file) return;
    setBusy('read');
    try {
      if (file.size > 4_450_000) throw Error('The backup file exceeds the 4.45 MB import limit.');
      let parsed: unknown;
      try { parsed = JSON.parse(await file.text()); } catch { throw Error('The selected file does not contain valid JSON.'); }
      const next = await api<ImportPreview>('importPreview', { backup: parsed });
      setBackup(parsed); setPreview(next);
    } catch (error) { setError(errorText(error)); setIssues(fieldErrors(error, '')); }
    finally { setBusy(''); if (input.current) input.current.value = ''; }
  }
  async function commit() {
    if (!preview || busy) return;
    setBusy('import'); setError('');
    try { onCommit(await api<Bank>('importCommit', { backup, duplicate })); onClose(); }
    catch (error) { setError(errorText(error)); setIssues(fieldErrors(error, '')); }
    finally { setBusy(''); }
  }
  return <Modal title="Import question bank" onClose={onClose}><div className="stack">
    <p className="muted">Choose a version 1 JSON backup. Review its contents before importing.</p>
    <Field label="Bank backup"><input ref={input} type="file" accept=".json,application/json" disabled={Boolean(busy)} onChange={event => void read(event.target.files?.[0])} /></Field>
    <ErrorNote message={error} />
    {Object.entries(issues).slice(0, 8).map(([key, message]) => <p className="field-error" key={key}>{key ? key + ' — ' : ''}{message}</p>)}
    {busy === 'read' && <Busy label="Validating backup…" />}
    {preview && <><p><strong>{preview.questions.length}</strong> questions · <strong>{preview.exams.length}</strong> exams</p>
      <ul className="import-list">{[...preview.questions.map(item => ({ ...item, kind: 'Question' })), ...preview.exams.map(item => ({ ...item, kind: 'Exam' }))].map(item =>
        <li key={item.kind + item.id}><span>{item.title || item.id} <small className="muted">· {item.kind}</small></span>{item.duplicate && <Badge tone="amber">Duplicate</Badge>}</li>)}</ul>
      <Select label="Duplicate IDs" value={duplicate} onChange={setDuplicate}><option value="skip">Skip existing IDs</option><option value="copy">Copy with new IDs</option></Select>
    </>}
    <div className="dialog-actions"><button className="button" onClick={onClose}>Cancel</button><button className="button primary" disabled={!preview || Boolean(busy)} onClick={() => void commit()}>
      {busy === 'import' ? 'Importing…' : 'Import backup'}</button></div>
  </div></Modal>;
}
