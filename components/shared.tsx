'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, CircleAlert, Clipboard, Download, LoaderCircle, X } from 'lucide-react';
import { statusLabels, type RunResult, type SampleResult } from '@/lib/model';

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly fields: Record<string, string> = {}) { super(message); }
}

export async function api<T>(action?: string, payload: object = {}): Promise<T> {
  const response = await fetch('/api/workbench', action ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...payload }), cache: 'no-store',
  } : { cache: 'no-store' });
  const json = await response.json();
  if (!response.ok) throw new ApiError(json.error || 'Request failed.', response.status, json.fields);
  return json as T;
}

export const errorText = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please retry.';

export function download(filename: string, content: string, type = 'text/plain') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export const fileName = (title: string) => (title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'main') + '.c';

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'blue' | 'green' | 'amber' | 'red' }) {
  return <span className={'badge badge-' + tone}>{children}</span>;
}

export function ErrorNote({ message }: { message?: string }) {
  return message ? <div className="notice danger" role="alert"><CircleAlert size={17} /><span>{message}</span></div> : null;
}

export function Busy({ label = 'Loading…' }: { label?: string }) {
  return <span className="busy" role="status"><LoaderCircle className="spin" size={16} />{label}</span>;
}

export function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return <label className="select-field"><span>{label}</span><span className="select-wrap"><select value={value} onChange={event => onChange(event.target.value)}>{children}</select><ChevronDown size={15} /></span></label>;
}

export function Head({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return <header className="view-head" data-enter=""><div><h1>{title}</h1>{detail && <p>{detail}</p>}</div>{children && <div className="head-actions">{children}</div>}</header>;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} className="dialog" onCancel={event => { event.preventDefault(); onClose(); }} aria-labelledby="dialog-title">
    <div className="dialog-head"><h2 id="dialog-title">{title}</h2><button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button></div>
    {children}
  </dialog>;
}

export function Confirm({ title, detail, label, onClose, onConfirm }: {
  title: string; detail: string; label: string; onClose: () => void; onConfirm: () => void;
}) {
  return <Modal title={title} onClose={onClose}><p className="muted">{detail}</p><div className="dialog-actions">
    <button className="button" onClick={onClose}>Cancel</button><button className="button primary" onClick={() => { onClose(); onConfirm(); }}>{label}</button>
  </div></Modal>;
}

export function Copy({ text, label = 'Copy output' }: { text: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  return <button className="button small" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setState('copied'); }
    catch { setState('failed'); }
    setTimeout(() => setState('idle'), 1800);
  }}>{state === 'copied' ? <Check size={15} /> : <Clipboard size={15} />}{state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy unavailable' : label}</button>;
}

export function SaveFile({ title, code }: { title: string; code: string }) {
  return <button className="button small" onClick={() => download(fileName(title), code)}><Download size={15} />Download .c</button>;
}

const showSpace = (value: string) => value.replace(/ /g, '·').replace(/\t/g, '→').replace(/\r/g, '␍').replace(/\n/g, '↵\n');

export function Output({ label, text, visibleSpaces = false }: { label: string; text: string; visibleSpaces?: boolean }) {
  return <div className="output"><div className="output-label">{label}</div><pre>{text === '' ? <span className="empty-output">(empty)</span> : visibleSpaces ? showSpace(text) : text}</pre></div>;
}

export function SampleResults({ results, sampleCount }: { results: SampleResult[]; sampleCount?: number }) {
  const [visibleSpaces, setVisibleSpaces] = useState(false);
  if (!results.length) return <div className="empty compact">No cases to run.</div>;
  const passed = results.filter(result => result.outcome === 'passed').length;
  return <div className="sample-results">
    <div className="section-row"><strong>{passed} / {results.length} cases passed</strong>
      <label className="check"><input type="checkbox" checked={visibleSpaces} onChange={event => setVisibleSpaces(event.target.checked)} /> Show whitespace</label>
    </div>
    {results.map((result, index) => {
      const privateCase = sampleCount !== undefined && index >= sampleCount;
      return <details className="sample" key={index} open={index === 0 || result.outcome !== 'passed'}>
        <summary><span>{privateCase ? 'Private case ' + (index - sampleCount! + 1) : 'Sample ' + (index + 1)}</span>
          <Badge tone={result.outcome === 'passed' ? 'green' : result.outcome === 'unavailable' ? 'amber' : 'red'}>{statusLabels[result.outcome]}</Badge></summary>
        <div className="sample-inside"><Output label="stdin" text={result.input} visibleSpaces={visibleSpaces} />
          <div className="equal-grid"><Output label="Expected stdout" text={result.expected} visibleSpaces={visibleSpaces} /><Output label="Actual stdout" text={result.stdout} visibleSpaces={visibleSpaces} /></div>
          {result.stderr && <Output label="stderr" text={result.stderr} />}
          {result.diagnostics && <Output label="Compiler diagnostics" text={result.diagnostics} />}
        </div></details>;
    })}
  </div>;
}

export function Console({ result, busy }: { result?: RunResult; busy?: boolean }) {
  const [visibleSpaces, setVisibleSpaces] = useState(false);
  return <div className="console">
    <div className="section-row"><h3>Console</h3>
      {busy ? <Busy label="Running C…" /> : result && <Badge tone={result.status === 'ok' ? 'green' : result.status === 'unavailable' ? 'amber' : 'red'}>{statusLabels[result.status]}</Badge>}
    </div>
    {!result ? <div className="empty compact">Run your program to see its output.</div> : <div className="stack narrow">
      {result.status === 'unavailable' && <p className="muted">The compiler service is unavailable. Your source is saved. Try again when it reconnects.</p>}
      <div className="section-row"><label className="check"><input type="checkbox" checked={visibleSpaces} onChange={event => setVisibleSpaces(event.target.checked)} /> Show whitespace</label><Copy text={result.stdout} /></div>
      <Output label="stdout" text={result.stdout} visibleSpaces={visibleSpaces} />
      <Output label="stderr" text={result.stderr} visibleSpaces={visibleSpaces} />
      <Output label="Compiler diagnostics" text={result.diagnostics} />
    </div>}
  </div>;
}
