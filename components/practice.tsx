'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Braces, Lightbulb, RotateCcw, Search } from 'lucide-react';
import { freshPractice, starter, topics, type Bootstrap, type PracticeEntry, type PublicQuestion, type Reveal } from '@/lib/model';
import type { Autosave } from './autosave';
import { Coding, Statement } from './coding';
import { Editor } from './editor';
import { showTraceAnswer, TraceAnswer } from './trace-answer';
import { api, Badge, Confirm, errorText, ErrorNote, Head, Output, Select } from './shared';

type PracticeProps = {
  questionId?: string; initialTopic: string; data: Bootstrap; go: (path: string) => void;
  autosave: Autosave; updateEntry: (id: string, entry: PracticeEntry) => void; needsAccount: () => boolean;
};
const resultLabel = (entry?: PracticeEntry) => entry?.result === 'correct' ? 'Completed' : entry?.result === 'missed' ? 'Needs review' : entry?.answer !== undefined || entry?.draft !== undefined ? 'Draft' : 'New';

export function Practice(props: PracticeProps) {
  const { questionId, initialTopic, data, go } = props;
  const [topic, setTopic] = useState(initialTopic);
  const [type, setType] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [progress, setProgress] = useState('');
  const [search, setSearch] = useState('');
  const question = data.questions.find(item => item.id === questionId);
  if (questionId) return question
    ? <PracticeQuestion {...props} question={question} />
    : <><Head title="Question unavailable" detail="This question may have been archived." /><button className="button" onClick={() => go('practice')}><ArrowLeft size={16} />Practice bank</button></>;

  const questionType = (item: PublicQuestion) => item.choices ? 'choices' : item.type;
  const items = data.questions.filter(question => (!topic || question.topics.some(value => value === topic)) &&
    (!type || questionType(question) === type) && (!difficulty || question.difficulty === difficulty) &&
    (!progress || resultLabel(data.practice[question.id]?.revision === question.revision ? data.practice[question.id] : undefined) === progress) &&
    (!search || question.title.toLowerCase().includes(search.toLowerCase())));
  return <><Head title="Practice" detail="Work through the published bank at your own pace." />
    <div className="filter-bar panel">
      <label className="search-field"><Search size={18} /><input type="search" aria-label="Search questions" placeholder="Search questions" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <Select label="Type" value={type} onChange={setType}><option value="">All types</option><option value="trace">Tracing</option><option value="choices">Choices</option><option value="coding">Coding</option></Select>
      <Select label="Topic" value={topic} onChange={setTopic}><option value="">All topics</option>{topics.map(item => <option key={item}>{item}</option>)}</Select>
      <Select label="Difficulty" value={difficulty} onChange={setDifficulty}><option value="">All levels</option>{['Beginner', 'Intermediate', 'Advanced'].map(item => <option key={item}>{item}</option>)}</Select>
      <Select label="Progress" value={progress} onChange={setProgress}><option value="">Any progress</option>{['New', 'Draft', 'Completed', 'Needs review'].map(item => <option key={item}>{item}</option>)}</Select>
    </div>
    <div className="section-row"><h2>Question bank</h2><span className="muted">{items.length} questions</span></div>
    <div className="bank-list">{items.map(question => {
      const entry = data.practice[question.id];
      const status = resultLabel(entry?.revision === question.revision ? entry : undefined);
      return <a className="panel bank-row" key={question.id} href={'#practice/' + question.id} onClick={event => { event.preventDefault(); go('practice/' + question.id); }}>
        <span className="structure-icon"><Braces size={18} /></span><div><strong>{question.title}</strong><p className="muted">{question.topicLabel ?? question.topics.join(' · ')}</p></div>
        <div className="badge-group"><Badge>{question.choices ? 'Choices' : question.type === 'trace' ? 'Tracing' : 'Coding'}</Badge><Badge>{question.difficulty}</Badge><Badge tone={status === 'Completed' ? 'green' : status === 'Needs review' ? 'amber' : 'neutral'}>{status}</Badge></div>
        <ArrowRight size={17} />
      </a>;
    })}</div>
    {!items.length && <div className="panel empty">No questions match these filters.</div>}
  </>;
}

function PracticeQuestion({ question, data, go, autosave, updateEntry, needsAccount }: PracticeProps & { question: PublicQuestion }) {
  const stored = data.practice[question.id];
  const [entry, setEntry] = useState(stored?.revision === question.revision ? stored : freshPractice(question.revision));
  const [hints, setHints] = useState<string[]>([]);
  const [moreHints, setMoreHints] = useState(true);
  const [reveal, setReveal] = useState<Reveal>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [reset, setReset] = useState(false);
  const [generation, setGeneration] = useState(0);
  const request = { questionId: question.id, revision: question.revision };

  useEffect(() => {
    if (!data.account || !stored?.hints) return;
    let cancelled = false;
    void api<{ hints: string[]; hintsLeft: boolean }>('practiceHint', { questionId: question.id, revision: question.revision })
      .then(result => { if (!cancelled) { setHints(result.hints); setMoreHints(result.hintsLeft); } }).catch(() => {});
    return () => { cancelled = true; };
  }, [question.id, question.revision, data.account, stored?.hints]);

  function save(patch: Partial<Pick<PracticeEntry, 'answer' | 'stdin' | 'draft'>>) {
    if (needsAccount()) return;
    const next = { ...entry, ...patch };
    setEntry(next);
    updateEntry(question.id, next);
    autosave.stage('practice:' + question.id, 'practiceSave', { ...request, ...patch });
  }

  async function perform(action: 'practiceReset' | 'practiceHint' | 'practiceReveal' | 'practiceTrace') {
    if (needsAccount() || busy) return;
    setBusy(action);
    setError('');
    try {
      await autosave.flush();
      if (action === 'practiceReveal') { setReveal(await api<Reveal>(action, request)); return; }
      const result = await api<{ entry: PracticeEntry; hints: string[]; hintsLeft: boolean }>(action, { ...request, answer: entry.answer ?? '', advance: true });
      setEntry(result.entry);
      updateEntry(question.id, result.entry);
      setHints(result.hints);
      setMoreHints(result.hintsLeft);
      if (action === 'practiceReset') {
        setReveal(undefined);
        setGeneration(value => value + 1);
      }
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(''); }
  }

  const tools = <div className="practice-tools stack">
    <div className="button-row"><button className="button" disabled={!moreHints || Boolean(busy)} onClick={() => void perform('practiceHint')}><Lightbulb size={17} />{moreHints ? 'Show next hint' : 'No more hints'}</button>
      <button className="button" disabled={Boolean(busy)} onClick={() => reveal ? setReveal(undefined) : void perform('practiceReveal')}>{reveal ? 'Hide' : 'Reveal'} {question.type === 'trace' ? 'explanation' : 'solution'}</button></div>
    {hints.length > 0 && <ol className="hints">{hints.map((hint, i) => <li key={i}>{hint}</li>)}</ol>}
    {reveal && <div className="panel pad stack">
      {question.type === 'trace' && <Output label={question.choices || question.answerLabel ? "Correct answer" : "Expected stdout"} text={showTraceAnswer(question, reveal.expected)} />}
      {reveal.solution && <Editor code={reveal.solution} label="Reference solution" readOnly compact />}
      {reveal.explanation && <p className="preserve">{reveal.explanation}</p>}
    </div>}
  </div>;

  return <>
    <button className="text-button back" onClick={() => go('practice')}><ArrowLeft size={16} />Practice bank</button>
    <Head title={question.title} detail={question.topicLabel ?? question.topics.join(' · ')}><Badge tone="blue">Untimed</Badge><Badge>{question.difficulty}</Badge>
      <button className="button" disabled={Boolean(busy)} onClick={() => setReset(true)}><RotateCcw size={16} />Fresh draft</button></Head>
    <ErrorNote message={error} />
    {question.type === 'coding'
      ? <div className="split-workspace"><div className="panel pad stack"><Statement question={question} />{tools}</div>
        <Coding key={generation} title={question.title} code={entry.draft ?? question.code} stdin={entry.stdin ?? ''} setCode={value => save({ draft: value })}
          setStdin={value => save({ stdin: value })} prepare={autosave.flush} question={question} initialGrade={entry.lastGrade} needsAccount={needsAccount}
          onGraded={(_, value) => { const next = value as PracticeEntry; setEntry(next); updateEntry(question.id, next); }} /></div>
      : <div className="split-workspace"><div className="panel pad stack"><h3>{question.choices ? 'Question' : 'Trace the code'}</h3><p className="preserve">{question.prompt}</p>
        {question.code && <Editor code={question.code} label="C tracing snippet" readOnly compact />}{question.stdin && <Output label="stdin" text={question.stdin} />}</div>
        <div className="panel pad stack"><TraceAnswer question={question} answer={entry.answer ?? ''} rows={7} onChange={answer => save({ answer })} />
          <div className="button-row"><button className="button primary" disabled={Boolean(busy) || Boolean(question.choices && !entry.answer)} onClick={() => void perform('practiceTrace')}>Check answer</button>
            {entry.result && <Badge tone={entry.result === 'correct' ? 'green' : 'red'}>{entry.result === 'correct' ? 'Correct' : 'Incorrect'}</Badge>}</div>
          {tools}
        </div></div>}
    {reset && <Confirm title="Start with a fresh draft?" detail="Your current draft and revealed hints will be cleared. Your practice record will stay." label="Start fresh"
      onClose={() => setReset(false)} onConfirm={() => void perform('practiceReset')} />}
  </>;
}

export function Playground({ data, autosave, needsAccount, update }: { data: Bootstrap; autosave: Autosave; needsAccount: () => boolean; update: (value: Bootstrap['playground']) => void }) {
  const [draft, setDraft] = useState(data.playground);
  function save(next: Bootstrap['playground']) {
    setDraft(next);
    update(next);
    if (data.account) autosave.stage('playground', 'savePlayground', { source: next.code, stdin: next.stdin });
  }
  return <><Head title="Playground" detail="Compile and run C17 programs with your own input."><Badge tone={data.judge ? 'green' : 'amber'}>{data.judge ? 'Compiler online' : 'Compiler unavailable'}</Badge></Head>
    <div className="playground">
      <Coding title="main" code={draft.code} stdin={draft.stdin} setCode={code => save({ ...draft, code })}
        setStdin={stdin => save({ ...draft, stdin })} prepare={autosave.flush} needsAccount={needsAccount}
        reset={() => save({ code: starter, stdin: '' })} />
    </div></>;
}
