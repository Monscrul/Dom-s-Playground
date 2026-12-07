'use client';

import { useRef, useState } from 'react';
import { Braces, Play, RotateCcw, Terminal, TestTubes } from 'lucide-react';
import { modeLabels, statusLabels, type Grade, type PublicQuestion, type RunResult, type SampleResult } from '@/lib/model';
import { Editor } from './editor';
import { api, Badge, Confirm, Console, errorText, ErrorNote, Output, SampleResults, SaveFile } from './shared';

export function Statement({ question }: { question: PublicQuestion }) {
  return <div className="statement stack">
    <div className="section-row"><h3>Problem</h3><Badge tone="blue">{question.points} pts</Badge></div>
    <p className="preserve">{question.prompt}</p>
    {question.constraints && <div className="rule preserve">{question.constraints}</div>}
    <dl className="spec">
      <dt>Input format</dt><dd className="preserve">{question.input}</dd>
      <dt>Output format</dt><dd className="preserve">{question.output}</dd>
    </dl>
    <p className="muted small-text">{modeLabels[question.comparison]}</p>
    <div className="stack narrow"><h3>Sample cases</h3>{question.samples.map((sample, index) => <details className="sample" key={index} open={index === 0}>
      <summary>Sample {index + 1}</summary><div className="sample-inside equal-grid">
        <Output label="stdin" text={sample.stdin} />
        <Output label="Expected stdout" text={sample.displayWithoutFinalNewline ? sample.stdout.replace(/\n$/, '') : sample.stdout} />
      </div>
    </details>)}</div>
  </div>;
}

export function GradeView({ grade, results }: { grade: Grade; results?: SampleResult[] }) {
  return <div className="stack narrow">
    <div className="section-row"><h3>Grading</h3><Badge tone={grade.status === 'pending' ? 'amber' : grade.score === grade.max ? 'green' : 'neutral'}>
      {grade.status === 'pending' ? 'Pending' : grade.status === 'unanswered' ? 'Unanswered' : grade.score + ' / ' + grade.max + ' points'}
    </Badge></div>
    {grade.status === 'pending' && <p className="muted">The judge could not finish grading. Retry when the service is ready.</p>}
    {grade.status === 'graded' && grade.privateTotal > 0 && <div className="notice"><span>Private cases passed {grade.privatePassed} / {grade.privateTotal}{grade.privateFailures.length > 0 ? ' · ' + grade.privateFailures.map(value => statusLabels[value as keyof typeof statusLabels] ?? value).join(', ') : ''}</span></div>}
    {(results ?? grade.samples).length > 0 && <SampleResults results={results ?? grade.samples} />}
  </div>;
}

type CodingProps = {
  title: string; code: string; stdin: string; setCode: (val: string) => void; setStdin: (val: string) => void; prepare: () => Promise<void>;
  question?: PublicQuestion; attemptId?: string; initialGrade?: Grade;
  onGraded?: (grade: Grade, entry: unknown) => void;
  examSubmit?: () => void; reset?: () => void; needsAccount?: () => boolean;
};

export function Coding({ title, code, stdin, setCode, setStdin, prepare, question, attemptId, reset, examSubmit, needsAccount, initialGrade, onGraded }: CodingProps) {
  const [busy, setBusy] = useState('');
  const [run, setRun] = useState<RunResult>();
  const [samples, setSamples] = useState<SampleResult[]>();
  const [grade, setGrade] = useState<Grade | undefined>(initialGrade);
  const [error, setError] = useState('');
  const [askReset, setAskReset] = useState(false);
  const submitting = useRef(false);
  const section = useRef<HTMLDivElement>(null);

  async function execute(action: 'run' | 'samples' | 'practiceGrade') {
    if (submitting.current || needsAccount?.()) return;
    submitting.current = true;
    setError('');
    setBusy(action);
    try {
      await prepare();
      const result = await api<{ run?: RunResult; results?: SampleResult[]; grade?: Grade; entry?: unknown; running?: boolean }>(action, {
        source: code, stdin, jobId: crypto.randomUUID(), questionId: question?.id, revision: question?.revision, id: attemptId,
      });
      if (result.run) setRun(result.run);
      if (result.results) setSamples(result.results);
      if (result.grade) { setGrade(result.grade); if (result.entry) onGraded?.(result.grade, result.entry); }
      if (result.running) setError('This job is already running.');
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(''); submitting.current = false; }
  }

  return <div className="coding-workbench stack" ref={section}>
    <div className="panel editor-panel">
      <div className="editor-title"><div><Braces size={17} /><span>main.c</span></div><div className="button-row">
        <SaveFile title={title} code={code} />
        {reset && <button className="button small" onClick={() => setAskReset(true)} disabled={Boolean(busy)}><RotateCcw size={15} />Reset</button>}
      </div></div>
      <Editor code={code} onChange={setCode} label="C source editor" compact={Boolean(question)} />
      <div className="runner-controls stack narrow">
        <label className="field"><span className="mono">stdin</span><textarea className="mono" aria-label="stdin" value={stdin} rows={3} onChange={event => setStdin(event.target.value)} spellCheck={false} autoCapitalize="off" placeholder="Type input here" /></label>
        <p className="muted small-text">Supply any input for <code>scanf</code> in stdin before you run.</p>
        <div className="button-row runner-actions">
          <button className="button primary" onClick={() => void execute('run')} disabled={Boolean(busy)}><Play size={16} />{busy === 'run' ? 'Running…' : 'Run'}</button>
          {question && <button className="button" onClick={() => void execute('samples')} disabled={Boolean(busy)}><TestTubes size={16} />{busy === 'samples' ? 'Running samples…' : 'Run Samples'}</button>}
          {question && (examSubmit ? <button className="button" onClick={examSubmit} disabled={Boolean(busy)}>Submit section</button>
            : <button className="button" onClick={() => void execute('practiceGrade')} disabled={Boolean(busy)}>{busy === 'practiceGrade' ? 'Grading…' : 'Submit'}</button>)}
        </div>
      </div>
    </div>
    <ErrorNote message={error} />
    <div className="panel pad"><Console result={run} busy={busy === 'run'} /></div>
    {samples && <div className="panel pad stack"><h3>Sample results</h3><SampleResults results={samples} /></div>}
    {grade && <div className="panel pad"><GradeView grade={grade} /></div>}
    {askReset && <Confirm title="Reset this draft?" detail="The editor will restore the starter code and clear stdin." label="Reset draft" onClose={() => setAskReset(false)} onConfirm={() => {
      reset?.(); setRun(undefined); setSamples(undefined); setGrade(undefined);
    }} />}
  </div>;
}
