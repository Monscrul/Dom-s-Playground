'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ClipboardCheck, Clock3, Flag, ListChecks, Play } from 'lucide-react';
import { type AttemptView, type PublicQuestion, type QuestionType } from '@/lib/model';
import type { Autosave } from './autosave';
import { Coding, GradeView, Statement } from './coding';
import { Editor } from './editor';
import { showTraceAnswer, TraceAnswer } from './trace-answer';
import { api, Badge, Busy, Confirm, errorText, ErrorNote, Head, Output, SaveFile } from './shared';

type Props = {
  id: string; initial?: AttemptView; autosave: Autosave; onChange: (value: AttemptView) => void;
  onUpdate: () => Promise<unknown>; go: (path: string) => void;
};
const minutes = (value: number) => value >= 60 ? Math.floor(value / 60) + ' hr' + (value % 60 ? ' ' + value % 60 + ' min' : '') : value + ' min';
function timeRemaining(deadline: number | null, now: number) {
  const left = Math.max(0, Math.ceil(((deadline ?? now) - now) / 1000));
  return { left, text: String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0') };
}

function answered(attempt: AttemptView, section: QuestionType, question: PublicQuestion) {
  const id = question.id;
  if (section === 'trace') return question.choices || question.answerLabel
    ? Boolean(attempt.answers[id]?.trim()) : Object.hasOwn(attempt.answers, id);
  const source = attempt.drafts[id];
  return Boolean(source?.trim() && source !== question.code);
}

export function ExamWorkspace({ id, initial, autosave, onChange, onUpdate, go }: Props) {
  const [attempt, setAttempt] = useState(initial);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('');
  const [now, setNow] = useState(Date.now());
  const automatic = useRef(false);
  const grading = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [gradingId, setGradingId] = useState('');
  const { flush, stage, status } = autosave;

  function saveView(next: AttemptView) {
    setAttempt(next);
    onChange(next);
  }

  useEffect(() => {
    if (initial) return;
    let live = true;
    void flush().catch(() => {}).then(() => api<AttemptView>('attempt', { id }))
      .then(item => { if (live) { setAttempt(item); onChange(item); } })
      .catch(error => { if (live) setError(errorText(error)); });
    return () => { live = false; };
  }, [id, flush, onChange, initial]);

  useEffect(() => {
    if (!attempt?.deadline) return;
    const deadline = attempt.deadline;
    let closed = false;
    let lastCheck = 0;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current < deadline || current - lastCheck < 1800) return;
      lastCheck = current;
      void flush().catch(() => {}).then(() => api<AttemptView>('attempt', { id }))
        .then(next => {
          if (closed || next.deadline === deadline) return;
          setAttempt(next); onChange(next); void onUpdate();
        }).catch(error => { if (!closed) setError(errorText(error)); });
    }, 250);
    return () => { closed = true; clearInterval(timer); };
  }, [attempt?.deadline, flush, id, onChange, onUpdate]);

  async function grade(ids: string[], automaticRetry = false) {
    if (grading.current || !ids.length) return;
    grading.current = true;
    for (const key of ids) {
      setGradingId(key);
      try {
        const next = await api<AttemptView>('gradeAttempt', { id, questionId: key });
        saveView(next);
      } catch (error) {
        if (!automaticRetry) setError(errorText(error));
      }
    }
    setGradingId('');
    grading.current = false;
    void onUpdate();
  }

  useEffect(() => {
    if (attempt?.phase !== 'review' || automatic.current) return;
    automatic.current = true;
    void grade(Object.keys(attempt.grades).filter(id => attempt.grades[id].status === 'pending'), true);
  }, [attempt?.phase]);

  async function transition(action: string, payload: object = {}) {
    if (busy) return;
    setBusy(action);
    setError('');
    try {
      await flush();
      const next = await api<AttemptView>(action, { id, ...payload });
      setNow(Date.now());
      saveView(next);
      void onUpdate();
      window.scrollTo(0, 0);
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(''); }
  }

  if (!attempt) return <><Head title="Mock exam" /><ErrorNote message={error} />{!error && <Busy label="Opening attempt…" />}</>;
  if (attempt.phase === 'review') return <Review attempt={attempt} go={go} error={error} gradingId={gradingId} retry={ids => void grade(ids)} checkRubric={async (key, index, selected) => {
    setAttempt(current => current ? { ...current, rubric: { ...current.rubric, [key + '-' + index]: selected } } : current);
    try {
      await api('rubric', { id, questionId: key, index, selected });
    } catch (error) { setError(errorText(error)); }
  }} />;
  if (attempt.phase === 'handoff') return <><Head title={attempt.exam.title} /> <ErrorNote message={error} />
    <section className="panel empty transition" data-enter=""><div className="structure-icon"><ClipboardCheck size={27} /></div><Badge tone="green">Part 1 submitted</Badge>
      <h2>Ready for practical coding?</h2><p>{attempt.expired.trace ? 'Time expired and your tracing answers were submitted. ' : 'Your tracing answers are saved. '}The {minutes(attempt.exam.codingMinutes)} timer starts when you continue.</p>
      <button className="button primary" disabled={Boolean(busy)} onClick={() => void transition('startCoding')}><Play size={17} />{busy ? 'Starting…' : 'Start part 2'}</button>
    </section></>;

  const section = attempt.phase;
  const items = attempt.exam.items.filter(item => item.type === section);
  const index = Math.min(items.length - 1, attempt.positions[section]);
  const item = items[index];
  const question = { ...attempt.questions[item.id].question, points: item.points };
  const complete = items.filter(item => answered(attempt, section, attempt.questions[item.id].question)).length;
  const unanswered = items.length - complete;
  const clock = timeRemaining(attempt.deadline, now);

  function patch(id: string, change: { answer?: string; draft?: string; stdin?: string; flagged?: boolean; position?: number }) {
    setAttempt(old => old && old.phase === section ? {
      ...old,
      answers: change.answer === undefined ? old.answers : { ...old.answers, [id]: change.answer },
      drafts: change.draft === undefined ? old.drafts : { ...old.drafts, [id]: change.draft },
      inputs: change.stdin === undefined ? old.inputs : { ...old.inputs, [id]: change.stdin },
      flags: change.flagged === undefined ? old.flags : { ...old.flags, [id]: change.flagged },
      positions: change.position === undefined ? old.positions : { ...old.positions, [section]: change.position },
    } : old);
    stage('attempt:' + attempt!.id + ':' + id, 'patchAttempt', { id: attempt!.id, questionId: id, ...change });
  }
  function move(position: number) {
    if (position < 0 || position >= items.length) return;
    patch(items[position].id, { position });
    heading.current?.focus({ preventScroll: true });
  }

  return <>
    <div className="exam-header" data-enter=""><div>
      <div className="button-row"><Badge tone="blue">{section === 'trace' ? 'Part 1 of 2' : 'Part 2 of 2'}</Badge>{attempt.preview && <Badge>Owner preview</Badge>}</div>
      <h1>{section === 'trace' ? 'Code tracing' : 'Practical coding'}</h1>
      <p className="muted">{attempt.exam.title}</p></div>
      <div className="exam-header-tools"><div className={'clock' + (clock.left <= 300 ? ' urgent' : '')} aria-label={clock.text + ' remaining'}><Clock3 size={19} /><span>{clock.text}</span><small>remaining</small></div>
        <button className="button" disabled={Boolean(busy)} onClick={() => setConfirm(true)}>Submit section</button></div>
    </div>
    <ErrorNote message={error} />
    <section className="panel navigator" aria-label="Question navigator">
      <div className="section-row"><strong>{complete} / {items.length} answered</strong><span className="save-indicator" aria-live="polite">{status === 'saving' ? 'Saving…' : status === 'failed' ? 'Save failed' : <><Check size={14} />Saved</>}</span></div>
      <div className="question-nav">{items.map(({ id }, i) => {
        const done = answered(attempt, section, attempt.questions[id].question);
        const flagged = attempt.flags[id];
        return <button key={id} className={'question-number ' + (done ? 'answered ' : '') + (i === index ? 'current ' : '') + (flagged ? 'flagged' : '')}
          aria-current={i === index ? 'step' : undefined} aria-label={'Question ' + (i + 1) + ', ' + (done ? 'answered' : 'unanswered') + (flagged ? ', flagged' : '')} onClick={() => move(i)}>
          {i + 1}{flagged && <Flag size={10} fill="currentColor" />}</button>;
      })}</div>
    </section>
    <div className="question-heading section-row"><div><p className="muted small-text">{question.topicLabel ?? question.topics.join(' · ')}</p><h2 tabIndex={-1} ref={heading}>{question.title}</h2></div>
      <button className={'button' + (attempt.flags[question.id] ? ' flagged-action' : '')} aria-pressed={Boolean(attempt.flags[question.id])} onClick={() => patch(question.id, { flagged: !attempt.flags[question.id] })}>
        <Flag size={16} />{attempt.flags[question.id] ? 'Flagged' : 'Flag for review'}</button></div>
    {section === 'trace'
      ? <div className="split-workspace" key={item.id}><div className="panel pad stack"><div className="section-row"><h3>{question.choices ? 'Question' : 'Trace the code'}</h3><Badge tone="blue">{item.points} pts</Badge></div>
        <p className="preserve">{question.prompt}</p>{question.code && <Editor code={question.code} label="C tracing snippet" readOnly compact />}
        {question.stdin && <Output label="stdin" text={question.stdin} />}</div>
        <div className="panel pad stack"><TraceAnswer question={question} answer={attempt.answers[item.id] ?? ''} rows={8} onChange={answer => patch(item.id, { answer })} />
          {!question.choices && !question.answerLabel && !Object.hasOwn(attempt.answers, item.id) && <button className="button small" onClick={() => patch(item.id, { answer: '' })}>Mark output as empty</button>}
        </div></div>
      : <div className="split-workspace" key={item.id}><div className="panel pad"><Statement question={question} /></div>
        <Coding title={question.title} code={attempt.drafts[item.id] ?? question.code} stdin={attempt.inputs[item.id] ?? ''} setCode={draft => patch(item.id, { draft })}
          setStdin={stdin => patch(item.id, { stdin })} prepare={flush} question={question} attemptId={attempt.id} examSubmit={() => setConfirm(true)} />
      </div>}
    <div className="section-row pager"><button className="button" disabled={index === 0} onClick={() => move(index - 1)}><ArrowLeft size={16} />Previous</button>
      <span className="muted mono">{index + 1} / {items.length}</span>
      <button className="button" disabled={index === items.length - 1} onClick={() => move(index + 1)}>Next<ArrowRight size={16} /></button></div>
    {confirm && <Confirm title="Submit this section?" detail={(unanswered ? unanswered + (unanswered === 1 ? ' question is unanswered. ' : ' questions are unanswered. ') : 'All questions are answered. ') + 'Your saved work will be locked.'}
      label="Submit section" onClose={() => setConfirm(false)} onConfirm={() => void transition('submitSection', { section })} />}
  </>;
}

function Review({ attempt, go, error, gradingId, retry, checkRubric }: {
  attempt: AttemptView; go: (path: string) => void; error: string; gradingId: string; retry: (ids: string[]) => void;
  checkRubric: (id: string, index: number, selected: boolean) => Promise<void>;
}) {
  const traces = attempt.exam.items.filter(item => item.type === 'trace');
  const coding = attempt.exam.items.filter(item => item.type === 'coding');
  const traceScore = traces.filter(item => attempt.traceScores[item.id]).reduce((sum, item) => sum + item.points, 0);
  const codingScore = Object.values(attempt.grades).reduce((sum, item) => sum + item.score, 0);
  const pending = coding.filter(item => attempt.grades[item.id]?.status === 'pending').map(item => item.id);
  const manual = coding.flatMap(item => attempt.questions[item.id].question.rubric.map((row, index) => ({ ...row, selected: attempt.rubric[item.id + '-' + index] })));
  return <>
    <Head title="Review your attempt" detail={attempt.exam.title}><button className="button" onClick={() => go('history')}><ArrowLeft size={16} />History</button></Head>
    <ErrorNote message={error} />
    {(attempt.expired.trace || attempt.expired.coding) && <div className="notice"><Clock3 size={17} />{attempt.expired.trace && attempt.expired.coding ? 'Both sections were' : (attempt.expired.trace ? 'Tracing was' : 'Coding was')} submitted when time expired.</div>}
    <div className="score-grid">
      <Score title="Code tracing" score={traceScore} max={traces.reduce((sum, item) => sum + item.points, 0)} detail={traces.filter(item => attempt.traceScores[item.id]).length + ' of ' + traces.length + ' correct'} />
      <Score title="Automated coding" score={codingScore} max={coding.reduce((sum, item) => sum + item.points, 0)} detail={pending.length ? 'Grading pending' : 'Test-case points'} />
      <Score title="Manual rubric" score={manual.filter(item => item.selected).reduce((sum, item) => sum + item.points, 0)} max={manual.reduce((sum, item) => sum + item.points, 0)} detail="Self-assessed points" />
    </div>
    {pending.length > 0 && <div className="notice section-row"><span>{gradingId ? 'Running grading cases…' : pending.length + (pending.length === 1 ? ' problem needs grading.' : ' problems need grading.')}</span>
      <button className="button small" disabled={Boolean(gradingId)} onClick={() => retry(pending)}>Retry grading</button></div>}
    <section className="stack"><h2>Code tracing review</h2>
      {traces.map(({ id, points }) => {
        const { question, reveal } = attempt.questions[id];
        const correct = attempt.traceScores[id];
        const didAnswer = answered(attempt, 'trace', question);
        const label = correct ? 'Correct' : didAnswer ? 'Incorrect' : 'Unanswered';
        return <details key={id} className="panel review-item"><summary><strong>{question.title}</strong><Badge tone={correct ? 'green' : 'amber'}>{label} · {correct ? points : 0}/{points}</Badge></summary>
          <div className="review-content stack">{(question.choices || question.answerLabel) && <p className="preserve">{question.prompt}</p>}{question.code && <Editor code={question.code} label={question.title + ' snippet'} readOnly compact />}
            <div className="equal-grid"><Output label={question.choices ? "Your answer" : question.answerLabel ?? "Your output"} text={didAnswer ? showTraceAnswer(question, attempt.answers[id]) : 'No answer'} /><Output label={question.choices || question.answerLabel ? "Correct answer" : "Expected output"} text={showTraceAnswer(question, reveal?.expected ?? '')} /></div>
            {reveal?.explanation && <p className="preserve">{reveal.explanation}</p>}
            {!correct && <button className="button" onClick={() => go('practice/' + id)}><ListChecks size={16} />Retry in Practice</button>}</div>
        </details>;
      })}
    </section>
    <section className="stack"><h2>Practical coding review</h2>
      {coding.map(({ id, points }) => {
        const { question, reveal } = attempt.questions[id];
        const grade = attempt.grades[id];
        const code = attempt.drafts[id];
        return <details key={id} className="panel review-item"><summary><strong>{question.title}</strong>
          <Badge tone={grade.status === 'pending' ? 'amber' : grade.score === points ? 'green' : 'neutral'}>{grade.status === 'pending' ? 'Pending' : grade.score + '/' + points + ' points'}</Badge></summary>
          <div className="review-content stack"><p>{question.prompt}</p><GradeView grade={grade} />
            <div className="section-row"><h3>Your submission</h3>{code !== undefined && <SaveFile title={question.title} code={code} />}</div>
            {code === undefined ? <p className="muted">No code submitted.</p> : <Editor code={code} label="Submitted C source" readOnly compact />}
            <h3>Reference solution</h3><Editor code={reveal?.solution ?? ''} label="Reference solution" readOnly compact />
            {reveal?.explanation && <p className="preserve">{reveal.explanation}</p>}
            {!!question.rubric.length && <fieldset className="rubric"><legend>Manual rubric</legend>{question.rubric.map((row, index) =>
              <label className="check" key={index}><input type="checkbox" checked={Boolean(attempt.rubric[id + '-' + index])} onChange={event => void checkRubric(id, index, event.target.checked)} /><span>{row.label}</span><Badge>+{row.points}</Badge></label>)}</fieldset>}
            {grade.status !== 'graded' || grade.score < points ? <button className="button" onClick={() => go('practice/' + id)}><ListChecks size={16} />Retry in Practice</button> : null}
          </div></details>;
      })}
    </section>
  </>;
}

function Score({ title, score, max, detail }: { title: string; score: number; max: number; detail: string }) {
  return <article className="panel score"><h2>{title}</h2><p><strong>{score}</strong><span> / {max}</span></p><span className="muted">{detail}</span></article>;
}
