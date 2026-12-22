import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import {
  Boxes,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  FileChartColumn,
  FlaskConical,
  History,
  LayoutDashboard,
  LockKeyhole,
  Menu,
  RadioTower,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react';
import type { Campaign, Listing } from '../server/data.ts';
import { Badge, CopyValue, date, pages, runLabel, type Page } from './common.tsx';
import { Overview } from './overview.tsx';
import { Observatory, Replay } from './activity.tsx';
import { Incidents, Lab } from './investigation.tsx';
import { Gates, Report } from './report.tsx';
import { loadRecording } from './recording.ts';
import './style.css';
import './story.css';

const icons = [
  LayoutDashboard,
  RadioTower,
  TriangleAlert,
  FlaskConical,
  History,
  FileChartColumn,
  ShieldCheck,
];
const views = [Overview, Observatory, Incidents, Lab, Replay, Report, Gates];
const slug = (p: Page) => p.toLowerCase().replaceAll(' ', '-');
function route() {
  const [path, seq] = location.hash.slice(1).split('/');
  const position = Number(seq);
  return {
    page: pages.find((p) => slug(p) === path) ?? pages[0],
    seq: Number.isSafeInteger(position) && position > 0 ? position : 1,
  };
}
async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`/api/campaigns${path}`, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Unavailable');
  return response.json();
}
function useLocalEvidence() {
  const [list, setList] = useState<Listing>();
  const [selected, select] = useState('');
  const [data, setData] = useState<Campaign>();
  const current = useRef<Campaign | undefined>(undefined);
  const [version, refresh] = useState(0);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    let force = true;
    async function update() {
      if (controller.signal.aborted) return;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
      let active = false;
      try {
        const listing = await get<Listing>('', signal);
        if (controller.signal.aborted) return;
        setList(listing);
        const previous = current.current;
        const preferred = selected || previous?.id;
        const item = preferred ? listing.campaigns.find((i) => i.id === preferred) : listing.campaigns[0];
        active = item?.status === 'running' || !!listing.pending;
        if (preferred && !item) throw new Error('Missing campaign');
        if (item && (item.id !== previous?.id || item.sequence !== previous.sequence || force)) {
          const next = await get<Campaign>(`/${item.id}`, signal);
          if (controller.signal.aborted) return;
          current.current = next;
          setData(next);
          force = false;
        }
        if (!controller.signal.aborted) setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = window.setTimeout(update, active ? 8000 : 30000);
        }
      }
    }
    void update();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [selected, version]);
  return {
    list,
    data,
    selected,
    loading,
    error,
    reload: () => {
      setLoading(true);
      refresh((v) => v + 1);
    },
    choose: (id: string) => {
      current.current = undefined;
      setData(undefined);
      setError(false);
      setLoading(true);
      select(id);
    },
  };
}
const recorded = import.meta.env.MODE === 'demo';
function useRecording(): ReturnType<typeof useLocalEvidence> {
  const [data, setData] = useState<Campaign>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    loadRecording(controller.signal)
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, []);
  return {
    data,
    list: undefined,
    selected: '',
    loading: !error && !data,
    error,
    choose: () => {},
    reload: () => {},
  };
}
const useEvidence = recorded ? useRecording : useLocalEvidence;
function Brand() {
  return (
    <div className="brand">
      <svg
        width="43"
        height="42"
        viewBox="0 0 46 44"
        aria-hidden="true"
        fill="none"
        strokeWidth="4.6"
        strokeLinecap="round"
      >
        <path d="M6 29 17 10a8 8 0 0 1 14 8L20 36" stroke="#39ecdc" />
        <path d="M40 15 29 34a8 8 0 0 1-14-8L26 8" stroke="#46baff" />
        <path d="m18 24 6-11" stroke="#a3fff9" />
      </svg>
      <div>
        DÉJÀ VU<small>Control room</small>
      </div>
    </div>
  );
}
function App() {
  const { list, data: c, selected, loading, error, reload, choose } = useEvidence();
  const [{ page, seq }, setRoute] = useState(route);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function change() {
      setRoute(route());
      setOpen(false);
      window.scrollTo(0, 0);
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        document.querySelector<HTMLButtonElement>('header .mobile')?.focus();
      }
    };
    window.addEventListener('hashchange', change);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('hashchange', change);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, []);
  const go = (next: Page, position?: number) => {
    location.hash = slug(next) + (position ? `/${position}` : '');
    setOpen(false);
  };
  const View = views[pages.indexOf(page)]!;
  const stale = c?.status === 'running' && Date.now() - Date.parse(c.updated) > 90000;
  return (
    <div className="shell">
      {open && <button className="backdrop" aria-label="Close navigation" onClick={() => setOpen(false)} />}
      <aside className={open ? 'open' : ''}>
        <Brand />
        <nav aria-label="Control room">
          {pages.map((p, i) => {
            const Icon = icons[i]!;
            return (
              <div key={p}>
                {(i === 0 || i === 4) && <small>{i ? 'Evidence' : 'Workspace'}</small>}
                <a
                  href={`#${slug(p)}`}
                  onClick={() => setOpen(false)}
                  aria-current={p === page ? 'page' : undefined}
                >
                  <Icon />
                  {p}
                </a>
              </div>
            );
          })}
        </nav>
        <div className="rail-end">
          <div>
            <Boxes size={18} />
            Omega orchestration
          </div>
          <small>Team Sanshar</small>
          <span>Reliability engineering</span>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <button
            className="mobile icon"
            aria-expanded={open}
            aria-label="Toggle navigation"
            onClick={() => {
              setOpen(!open);
              if (!open)
                requestAnimationFrame(() =>
                  document.querySelector<HTMLAnchorElement>('nav a[aria-current]')?.focus(),
                );
            }}
          >
            {open ? <X /> : <Menu />}
          </button>
          <div className="crumb">
            <span>Control room</span>
            <ChevronRight size={14} />
            {page}
          </div>
          <div className="tools">
            {recorded ? (
              <span className="recorded">
                <History size={15} /> Recorded evidence
              </span>
            ) : (
              <>
                <span className="read-only">
                  <LockKeyhole size={13} />
                  Read-only
                </span>
                <label className="select campaign">
                  <History size={16} />
                  <select
                    aria-label="Campaign"
                    value={c?.id ?? selected}
                    disabled={!list?.campaigns.length}
                    onChange={(e) => {
                      choose(e.target.value);
                      go(page);
                    }}
                  >
                    {!c && !selected && <option value="">Select campaign</option>}
                    {(c?.id || selected) &&
                      !list?.campaigns.some((item) => item.id === (c?.id ?? selected)) && (
                        <option value={c?.id ?? selected}>
                          Unavailable · {(c?.id ?? selected).slice(0, 8)}
                        </option>
                      )}
                    {list?.campaigns.map((item) => (
                      <option key={item.id} value={item.id}>
                        {runLabel(item)} · {item.id.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={14} />
                </label>
                <button
                  className="icon"
                  title="Refresh evidence"
                  aria-label="Refresh evidence"
                  onClick={reload}
                  disabled={loading}
                >
                  <RefreshCw size={16} className={loading ? 'spin' : ''} />
                </button>
              </>
            )}
          </div>
        </header>
        <main>
          {(error || stale || !!list?.pending) && (
            <p className="notice amber" role="status">
              <CircleAlert size={16} />
              {error
                ? recorded
                  ? 'Recorded evidence unavailable. Check the static export.'
                  : `Evidence unavailable. ${c ? 'Showing the last readable snapshot.' : 'Check the local server or retry.'}`
                : stale
                  ? 'No recent checkpoint. The recorded running state does not confirm a live process.'
                  : `${list?.pending} campaign record(s) not yet readable.`}
            </p>
          )}
          {!c ? (
            <section className="panel empty">
              <RadioTower />
              <h2>{loading ? 'Reading local evidence…' : 'No campaign evidence available'}</h2>
              <p>
                {recorded
                  ? 'Only the selected historical recording is used.'
                  : 'This read-only view discovers campaigns in runs/campaigns. Refresh after a checkpoint is saved.'}
              </p>
            </section>
          ) : (
            <>
              <div className="page-heading">
                <div>
                  <div className="title-line">
                    <h1>
                      {page === 'Overview'
                        ? 'Campaign overview'
                        : page === 'Morning Report'
                          ? 'The Morning After'
                          : page}
                    </h1>
                    <Badge value={c.status} text={c.status === 'running' ? 'Recorded running' : undefined} />
                  </div>
                  <div className="meta">
                    <span>{runLabel(c)}</span>
                    <b>·</b>
                    {date(c.started)}
                    <b>·</b>
                    <CopyValue value={c.id} />
                  </div>
                </div>
                {page !== 'Morning Report' && (
                  <button className="primary" onClick={() => go('Morning Report')}>
                    <FileChartColumn size={16} />
                    Morning report
                  </button>
                )}
              </div>
              <View key={`${c.id}-${page}-${seq}`} c={c} go={go} seq={seq} />
              <footer>
                <span>
                  {recorded ? 'Recorded evidence' : 'Local evidence'} · {c.sequence.toLocaleString()} events
                </span>
                <span>Last record {c.updated.slice(11, 19)} UTC</span>
              </footer>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
