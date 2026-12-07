'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownRight, ArrowLeft, ArrowRight, Braces, Check, ChevronRight, ClipboardList, Clock3,
  Code2, FileCode2, FunctionSquare, GitBranch, History, House, List, LogIn, LogOut, Menu,
  PencilRuler, Play, Plus, Repeat2, Terminal, X,
} from 'lucide-react';
import { type AttemptSummary, type AttemptView, type Bootstrap, type Exam, type ExamSummary, type PracticeEntry, starter, topics } from '@/lib/model';
import { api, Badge, Busy, errorText, ErrorNote, Head, Modal } from './shared';
import { useAutosave } from './autosave';
import { ExamWorkspace } from './exam';
import { Playground, Practice } from './practice';
import { Studio } from './studio';

const nav = [
  { label: 'Home', path: 'home', icon: House },
  { label: 'Mock Exam', path: 'mock-exam', icon: ClipboardList },
  { label: 'Practice', path: 'practice', icon: Braces },
  { label: 'Playground', path: 'playground', icon: Terminal },
  { label: 'Question Studio', path: 'studio', icon: PencilRuler },
  { label: 'History', path: 'history', icon: History },
];
const topicIcons = [FunctionSquare, GitBranch, Repeat2, List, ArrowDownRight];
const initial: Bootstrap = { account: null, local: false, judge: false, questions: [], exams: [], attempts: [], practice: {}, playground: { code: starter, stdin: '' } };
const currentRoute = () => window.location.hash.slice(1) || 'home';

export function Workbench() {
  const [route, setRoute] = useState('home');
  const [data, setData] = useState<Bootstrap>(initial);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [starting, setStarting] = useState(false);
  const [active, setActive] = useState<AttemptView>();
  const autosave = useAutosave();
  const { setup, flush } = autosave;

  const refresh = useCallback(async () => {
    try {
      const next = await api<Bootstrap>();
      await setup(next.account?.id);
      setData(next);
      setError('');
      return next;
    } catch (error) { setError(errorText(error)); return undefined; }
    finally { setLoaded(true); }
  }, [setup]);

  useEffect(() => { void refresh().then(result => { if (result?.account) void api<Bootstrap>().then(setData).catch(() => {}); }); }, [refresh]);
  useEffect(() => {
    const change = () => { setRoute(currentRoute()); setMenu(false); };
    change();
    window.addEventListener('hashchange', change);
    const save = () => { void flush().catch(() => {}); };
    window.addEventListener('pagehide', save);
    const onVisibility = () => { if (document.visibilityState === 'hidden') save(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('hashchange', change);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flush]);

  const go = useCallback((next: string) => {
    setMenu(false);
    if (currentRoute() === next) return;
    window.location.hash = next === 'home' ? '' : next;
    setRoute(next);
    window.scrollTo(0, 0);
  }, []);

  const needsAccount = () => {
    if (data.account) return false;
    setSignIn(true);
    return true;
  };

  async function start(examId: string, previewExam?: Exam) {
    if (starting || needsAccount()) return;
    setStarting(true);
    setError('');
    try {
      await flush();
      const attempt = await api<AttemptView>('startAttempt', { id: crypto.randomUUID(), examId, preview: Boolean(previewExam), previewExam });
      setActive(attempt);
      go('attempt/' + attempt.id);
      void refresh();
    } catch (error) { setError(errorText(error)); }
    finally { setStarting(false); }
  }

  function updatePractice(id: string, entry: PracticeEntry) {
    setData(current => ({ ...current, practice: { ...current.practice, [id]: entry } }));
  }
  const defaultExam = data.exams.find(exam => exam.id === 'c-finals') ?? data.exams[0];
  const activeAttempt = data.attempts.find(attempt => attempt.phase !== 'review' && !attempt.preview);
  const [page, search = ''] = route.split('?');
  const path = page.split('/')[0];
  const navPath = path === 'attempt' ? (active?.phase === 'review' ? 'history' : 'mock-exam') : path;
  const title = nav.find(item => item.path === navPath)?.label || 'Home';

  return <div className="app">
    <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a>
    <aside className={'sidebar' + (menu ? ' open' : '')}>
      <a className="brand" href="#home" onClick={() => go('home')}><span className="brand-mark"><Terminal size={22} /></span><span>C Finals<small>Workbench</small></span></a>
      <nav aria-label="Main navigation" className="site-navigation">
        {nav.map(({ label, path, icon: Icon }) => <a href={'#' + path} onClick={event => { event.preventDefault(); go(path); }}
          className={navPath === path ? 'nav-link active' : 'nav-link'} aria-current={navPath === path ? 'page' : undefined} key={path}><Icon size={19} /><span>{label}</span>{navPath === path && <span className="nav-active-mark" />}</a>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="runtime-indicator"><span className={data.judge ? 'online' : 'offline'} /><span>{!loaded ? 'Checking compiler…' : data.judge ? 'Compiler online' : 'Compiler unavailable'}</span><small>C17</small></div>
        <button className="account-button" onClick={async () => {
          if (data.account && !data.account.guest) {
            try { await flush(); await api('logout'); setActive(undefined); go('home'); await refresh(); }
            catch (error) { setError(errorText(error)); }
          } else setSignIn(true);
        }} disabled={!loaded}>
          <span className="avatar">{data.account?.guest || !data.account ? <Terminal size={16} /> : data.account.owner ? 'O' : 'S'}</span>
          <span>{data.account?.owner ? 'Owner account' : data.account && !data.account.guest ? 'Student account' : 'Student workspace'}<small>{data.account && !data.account.guest ? 'Sign out' : 'Sign in'}</small></span>
          {data.account && !data.account.guest ? <LogOut size={16} /> : <LogIn size={16} />}
        </button>
      </div>
    </aside>
    {menu && <button aria-label="Close navigation" className="mobile-backdrop" onClick={() => setMenu(false)} />}
    <div className="main-shell">
      <header className="topbar">
        <div className="breadcrumbs"><button className="icon-button mobile-menu" aria-label={menu ? 'Close navigation' : 'Open navigation'} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={21} /> : <Menu size={21} />}</button>
          <span className="crumb-home">Workbench</span><ChevronRight className="crumb-chevron" size={14} /><span>{title}</span></div>
        <div className="top-status"><span className={data.judge ? 'online' : 'offline'} />{data.judge ? 'C17 ready' : loaded ? 'Judge offline' : 'Checking judge'}</div>
      </header>
      <main id="main-content" className={'content ' + (path === 'home' ? 'home-content' : '')} tabIndex={-1}>
        <ErrorNote message={error} />
        {autosave.status === 'failed' && <div className="notice danger" role="alert"><span>Autosave failed. {autosave.problem}</span><button className="button small" onClick={() => { void flush().catch(() => {}); }}>Retry save</button></div>}
        {path === 'home' && <Home exam={defaultExam} current={activeAttempt} go={go}
          start={() => activeAttempt ? go('attempt/' + activeAttempt.id) : defaultExam?.available ? void start(defaultExam.id) : go('mock-exam')}
          starting={starting} />}
        {path !== 'home' && !loaded && <Busy />}
        {loaded && path === 'mock-exam' && <MockExams exams={data.exams} current={data.attempts.filter(item => item.phase !== 'review' && !item.preview)} start={start} go={go} starting={starting} />}
        {loaded && path === 'attempt' && <ExamWorkspace key={route} id={route.split('/')[1]} initial={active?.id === route.split('/')[1] ? active : undefined}
          autosave={autosave} onChange={setActive} onUpdate={refresh} go={go} />}
        {loaded && path === 'practice' && <Practice key={route} questionId={page.split('/')[1]} initialTopic={new URLSearchParams(search).get('topic') || ''} data={data} go={go} autosave={autosave} updateEntry={updatePractice} needsAccount={needsAccount} />}
        {loaded && path === 'playground' && <Playground key={data.account?.id ?? 'anonymous'} data={data} autosave={autosave} needsAccount={needsAccount} update={playground => setData(current => ({ ...current, playground }))} />}
        {loaded && path === 'studio' && (data.account?.owner
          ? <Studio key={data.account.id} go={go} route={route} onChange={refresh} preview={exam => start(exam.id, exam)} />
          : <><Head title="Question Studio" detail="Write questions and assemble your own mock exams." /><div className="panel empty"><PencilRuler size={30} /><h2>Owner sign-in</h2><p>Sign in with the owner account to edit the bank.</p><button className="button primary" onClick={() => setSignIn(true)}><LogIn size={16} />Sign in</button></div></>)}
        {loaded && path === 'history' && <HistoryView attempts={data.attempts} go={go} />}
      </main>
    </div>
    {signIn && <SignIn local={data.local} onClose={() => setSignIn(false)} onSuccess={async () => {
      setActive(undefined);
      await refresh();
      setSignIn(false);
    }} />}
  </div>;
}

function SignIn({ local, onClose, onSuccess }: { local: boolean; onClose: () => void; onSuccess: () => Promise<void> }) {
  const [email, setEmail] = useState(local ? 'owner@workbench.local' : '');
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailure('');
    try { await api('login', { email, password }); await onSuccess(); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <Modal title="Sign in" onClose={onClose}><form className="stack" onSubmit={submit}>
    {local && <p className="muted">Use the owner email and password from your local setup.</p>}
    <label className="field"><span>Email</span><input type="email" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></label>
    <label className="field"><span>Password</span><input type="password" required autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label>
    <ErrorNote message={failure} /><div className="dialog-actions"><button type="button" className="button" onClick={onClose}>Cancel</button>
      <button className="button primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></div>
  </form></Modal>;
}

function TerminalPreview() {
  return <div className="hero-art" aria-hidden="true">
    <div className="orbits" /><div className="terminal-preview" data-motion="terminal">
      <div className="terminal-top"><span className="terminal-dots"><i /><i /><i /></span><span>finals.c</span><Code2 size={15} /></div>
      <pre className="terminal-code"><span><i>01</i><b>#include</b> <em>&lt;stdio.h&gt;</em></span>
        <span><i>02</i></span><span><i>03</i><b>int</b> main(<b>void</b>) {'{'}</span>
        <span><i>04</i>{'    '}puts(<em>&quot;Ready for finals.&quot;</em>);</span>
        <span><i>05</i>{'    '}<b>return</b> <mark>0</mark>;</span><span><i>06</i>{'}'}</span>
      </pre>
      <div className="terminal-bottom"><span>❯</span><span>Ready for finals.</span><span className="terminal-cursor" /></div>
    </div>
  </div>;
}

function Home({ exam, current, start, go, starting }: {
  exam?: ExamSummary; current?: AttemptSummary; start: () => void; go: (path: string) => void; starting: boolean;
}) {
  const trace = exam?.items.filter(item => item.type === 'trace').length ?? 12;
  const code = exam?.items.filter(item => item.type === 'coding').length ?? 3;
  const mins = (exam?.traceMinutes ?? 30) + (exam?.codingMinutes ?? 105);
  return <>
    <section className="hero" data-enter="" aria-labelledby="home-title">
      <div className="hero-copy">
        <div className="hero-kicker"><span /><span>C PROGRAMMING</span></div>
        <h1 id="home-title">C Finals<br /><em>Workbench</em></h1>
        <p>Trace the output, write real C programs, and get ready for your programming final.</p>
        <div className="hero-actions">
          <button className="button primary" disabled={starting} onClick={start}><Play size={17} fill="currentColor" />{current ? 'Resume attempt' : starting ? 'Starting…' : 'Start mock exam'}</button>
          <button className="button hero-secondary" onClick={() => go(current ? 'mock-exam' : 'playground')}><Terminal size={17} />{current ? 'Browse mock exams' : 'Open playground'}</button>
        </div>
      </div>
      <TerminalPreview />
    </section>
    <section className="home-section" aria-labelledby="exam-structure">
      <div className="section-row"><h2 id="exam-structure">Exam structure</h2><span className="duration"><Clock3 size={15} />{formatMinutes(mins)} total</span></div>
      <div className="equal-grid">
        <article className="structure-card"><div className="structure-icon"><Braces size={23} /></div><div><span className="part-label">PART 01</span><h3>Code tracing</h3><p>Predict the exact output of short C programs.</p><div className="structure-meta"><span>{trace} questions</span><span>{formatMinutes(exam?.traceMinutes ?? 30)}</span></div></div></article>
        <article className="structure-card"><div className="structure-icon"><FileCode2 size={23} /></div><div><span className="part-label">PART 02</span><h3>Practical coding</h3><p>Write programs from problem specs and sample cases.</p><div className="structure-meta"><span>{code} problems</span><span>{formatMinutes(exam?.codingMinutes ?? 105)}</span></div></div></article>
      </div>
    </section>
    <section className="home-section topics-section" aria-labelledby="topics-title">
      <div className="section-row"><h2 id="topics-title">Topics covered</h2><button className="text-button" onClick={() => go('practice')}>Browse practice <ArrowRight size={15} /></button></div>
      <div className="topic-chips">{topics.map((topic, i) => {
        const Icon = topicIcons[i];
        return <button className="topic-chip" key={topic} onClick={() => go('practice?topic=' + encodeURIComponent(topic))}><Icon size={16} />{topic}</button>;
      })}</div>
    </section>
    <section className="studio-callout"><div className="structure-icon"><PencilRuler size={21} /></div><div><h2>Build your own question</h2><p>Add a tracing exercise or a coding problem to your bank.</p></div><button className="button" onClick={() => go('studio/new')}><Plus size={16} />Create question</button></section>
  </>;
}

export function formatMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return [hours ? hours + ' hr' : '', minutes % 60 ? minutes % 60 + ' min' : ''].filter(Boolean).join(' ') || '0 min';
}

function MockExams({ exams, current, start, go, starting }: {
  exams: ExamSummary[]; current: AttemptSummary[]; start: (id: string) => void; go: (path: string) => void; starting: boolean;
}) {
  return <><Head title="Mock Exam" detail="Rehearse your final with separately timed tracing and coding sections." />
    {current.length > 0 && <section className="stack"><h2>In progress</h2>{current.map(item => <AttemptRow key={item.id} item={item} go={go} />)}</section>}
    <section className="stack"><h2>Available exams</h2>{exams.length === 0 && <div className="empty panel">There are no published exams.</div>}
      {exams.map(exam => <article key={exam.id} className="panel exam-list-card">
        <div className="structure-icon"><ClipboardList size={22} /></div><div><h3>{exam.title}</h3><p className="muted">{exam.items.filter(item => item.type === 'trace').length} traces · {exam.items.filter(item => item.type === 'coding').length} coding problems · {formatMinutes(exam.traceMinutes + exam.codingMinutes)}</p>
          {!exam.available && <p className="muted">Some exam questions are unavailable.</p>}</div>
        <button className="button primary" disabled={starting || !exam.available} onClick={() => start(exam.id)}><Play size={16} />{starting ? 'Starting…' : 'Start exam'}</button>
      </article>)}
    </section></>;
}

function AttemptRow({ item, go }: { item: AttemptSummary; go: (path: string) => void }) {
  const complete = item.phase === 'review';
  return <article className="panel attempt-row"><div className="structure-icon"><History size={20} /></div>
    <div><h3>{item.title}</h3><p className="muted">{new Date(item.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}{item.preview ? ' · Owner preview' : ''}</p></div>
    <Badge tone={complete ? item.pending ? 'amber' : 'green' : 'blue'}>{complete ? item.pending ? 'Grading pending' : 'Completed' : item.phase === 'handoff' ? 'Between sections' : 'In progress'}</Badge>
    <button className="button" onClick={() => go('attempt/' + item.id)}>{complete ? 'Review' : 'Resume'}<ChevronRight size={15} /></button>
  </article>;
}

function HistoryView({ attempts, go }: { attempts: AttemptSummary[]; go: (path: string) => void }) {
  return <><Head title="History" detail="Resume saved attempts and review your submitted work." />
    {attempts.length ? <div className="stack">{attempts.map(item => <AttemptRow key={item.id} item={item} go={go} />)}</div>
      : <div className="empty panel"><History size={32} /><h2>No attempts yet</h2><p>Start a mock exam to build your history.</p><button className="button primary" onClick={() => go('mock-exam')}>Browse mock exams <ArrowRight size={16} /></button></div>}
  </>;
}
