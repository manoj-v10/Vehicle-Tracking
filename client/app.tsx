import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Context,
  langContext,
  useT,
  useAction,
  useData,
  api,
  Notice,
  Status,
  Facts,
  type R,
} from './ui'
import { Detail, Register, Inbox, Reports, Admin, gps } from './screens'
import { FleetMap } from './Map'
import { display, type Lang } from '../shared/strings'
import './style.css'
const paths: Record<string, string> = {
  brand: 'M3 16 9 4h6l6 12-9 5z M9 4l3 17 3-17 M5 13h14',
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  vehicles:
    'M2 5h12v11H2z M14 9h4l4 4v3h-8 M5 16a2 2 0 1 0 4 0 M16 16a2 2 0 1 0 4 0',
  inbox: 'M3 5h18v14H3z M3 6l9 7 9-7',
  reports: 'M4 20h16 M6 16V9 M12 16V4 M18 16v-6',
  accounts: 'M4 21v-2a8 8 0 0 1 16 0v2 M12 3a4 4 0 1 0 .01 0z',
  total: 'M2 6h13v10H2z M15 9h4l3 4v3h-7 M5 18h2 M17 18h2',
  moving: 'M3 16l6-6 4 3 7-8 M14 5h6v6',
  stopped: 'M8 5v14 M16 5v14',
  offline:
    'M3 3l18 18 M3 10c2-2 4-3 6-3 M14 7c3 0 5 1 7 3 M7 14c2-2 5-2 7-1 M11 18h2',
  active: 'M6 5a2 2 0 1 0 .01 0z M18 15a2 2 0 1 0 .01 0z M6 9v5c0 4 5 4 7 4',
  attention: 'M12 3 2 20h20z M12 9v4 M12 16v1',
  signOut: 'M10 4H4v16h6 M10 12h11 M17 8l4 4-4 4',
}
function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name] || paths.brand} />
    </svg>
  )
}
function Brand() {
  const { t } = useT()
  return (
    <div className="brand">
      <span className="brand-mark">
        <Icon name="brand" size={29} />
      </span>
      <div>
        <b>{t('app')}</b>
        <small>{t('department')}</small>
      </div>
    </div>
  )
}
function Language({ onChange }: { onChange: (l: Lang) => void }) {
  const { lang, t } = useT()
  return (
    <div className="lang" role="group" aria-label={t('language')}>
      {(['en', 'ta'] as const).map((l) => (
        <button
          key={l}
          aria-pressed={lang === l}
          lang={l}
          onClick={() => onChange(l)}
        >
          {t(l === 'en' ? 'english' : 'tamil')}
        </button>
      ))}
    </div>
  )
}
function Login({
  login,
  change,
}: {
  login: (u: R) => void
  change: (l: Lang) => void
}) {
  const { t, lang } = useT(),
    [name, N] = useState('admin'),
    [pass, P] = useState('')
  const a = useAction()
  return (
    <main className="login">
      <section className="login-art">
        <Brand />
        <div className="art-grid" aria-hidden="true">
          <div className="orbit o1" />
          <div className="orbit o2" />
          <div className="orbit o3" />
          <span className="pin p1" />
          <span className="pin p2" />
          <span className="pin p3" />
        </div>
        <div className="login-title">
          <span className="demo-light">
            <i />
            {t('demo')}
          </span>
          <h1>{t('loginTitle')}</h1>
          <p>
            {t('brandRegion')} · {t('loginLine')}
          </p>
        </div>
      </section>
      <section className="login-right">
        <Language onChange={change} />
        <form
          className="login-form"
          onSubmit={(e) => {
            e.preventDefault()
            a.run(async () => {
              const u = await api('auth/login', {
                username: name,
                password: pass,
              })
              if (sessionStorage.getItem('loginLang')) {
                await api('users/me/preferences', { language: lang }, 'PUT')
                u.language = lang
                sessionStorage.removeItem('loginLang')
              }
              login(u)
            })
          }}
        >
          <span className="eyebrow">{t('workspace')}</span>
          <h2>{t('signIn')}</h2>
          <p>{t('loginHelp')}</p>
          <label>
            {t('userName')}
            <input
              autoComplete="username"
              required
              value={name}
              maxLength={40}
              onChange={(e) => N(e.target.value)}
            />
          </label>
          <label>
            {t('password')}
            <input
              type="password"
              autoComplete="current-password"
              required
              value={pass}
              maxLength={128}
              onChange={(e) => P(e.target.value)}
            />
          </label>
          <Notice code={a.result} />
          <button className="primary" disabled={a.busy}>
            {a.busy ? t('loading') : t('signIn')} →
          </button>
        </form>
      </section>
    </main>
  )
}
function Console({
  u,
  change,
  logout,
}: {
  u: R
  change: (l: Lang) => void
  logout: () => void
}) {
  const { t, lang } = useT(),
    [page, P] = useState('overview'),
    [chosen, C] = useState(''),
    [rev, Rv] = useState(0),
    [connected, Conn] = useState(false),
    [query, Q] = useState(''),
    [status, S] = useState(''),
    [sort, O] = useState('unit'),
    [error, E] = useState('')
  const refresh = () => Rv((x) => x + 1)
  useEffect(() => {
    let closed = false,
      retry: ReturnType<typeof setTimeout>,
      ws: WebSocket
    const poll = setInterval(refresh, 30000)
    function connect() {
      ws = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') +
          location.host +
          '/updates',
      )
      ws.onopen = () => {
        Conn(true)
        refresh()
      }
      ws.onmessage = refresh
      ws.onclose = () => {
        if (!closed) {
          Conn(false)
          retry = setTimeout(connect, 3000)
        }
      }
    }
    connect()
    return () => {
      closed = true
      clearInterval(poll)
      clearTimeout(retry)
      ws.close()
    }
  }, [])
  const load = useData(async () => {
    const [vs, summary, msgs] = await Promise.all([
      api<R[]>('vehicles'),
      api<R>('dashboard/summary'),
      api<R[]>('messages'),
    ])
    return { vs, summary, msgs, at: new Date().toISOString() }
  }, [rev])
  const vs = load.value?.vs || [],
    msgs = load.value?.msgs || [],
    v = vs.find((v) => v.id === chosen) || vs[0],
    id = v?.id || ''
  const trail = useData(async () => {
    if (!id || page !== 'overview') return null
    const [history, live] = await Promise.all([
      api('vehicles/' + id + '/history'),
      api('vehicles/' + id + '/live'),
    ])
    return { id, history, plan: live.plan }
  }, [id, page, rev])
  function navigate(p: string) {
    P(p)
    window.scrollTo({ top: 0 })
  }
  function detail(id: string) {
    C(id)
    navigate('detail')
  }
  const nav = [
    'overview',
    'vehicles',
    'inbox',
    'reports',
    ...(u.role === 'admin' ? ['accounts'] : []),
  ]
  const reg = {
    vs,
    u,
    pick: detail,
    query,
    setQuery: Q,
    status,
    setStatus: S,
    sort,
    setSort: O,
  }
  const filtered = vs.filter(
    (row) =>
      (!status || row.status === status) &&
      [row.unit, row.registration, row.driver]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  return (
    <div className="shell">
      <aside>
        <Brand />
        <span className="nav-title">{t('workspace')}</span>
        <nav aria-label={t('navigation')}>
          {nav.map((k) => (
            <button
              key={k}
              aria-current={page === k ? 'page' : undefined}
              className={
                page === k || (page === 'detail' && k === 'vehicles')
                  ? 'current'
                  : ''
              }
              onClick={() => navigate(k)}
            >
              <Icon name={k} />
              <span>{t(k)}</span>
            </button>
          ))}
        </nav>
        <div className="identity">
          <span className="avatar">{u.username.slice(0, 2).toUpperCase()}</span>
          <div>
            <b>{u.username}</b>
            <small>{t(u.role)}</small>
          </div>
          <button
            title={t('signOut')}
            aria-label={t('signOut')}
            onClick={() =>
              api('auth/logout', {})
                .then(logout)
                .catch((e) => E(e.message))
            }
          >
            <Icon name="signOut" size={18} />
          </button>
        </div>
      </aside>
      <main className="workspace">
        <header>
          <div className="location">
            <i />
            {t('brandRegion')} <span>/</span> {t('controlRoom')}
          </div>
          <Language onChange={change} />
        </header>
        <div className="content">
          <div className="heading">
            <div>
              <span className="eyebrow">{t('operations')}</span>
              <h1>{t(page)}</h1>
            </div>
            <div className="state">
              <span className="demo-tag">
                <i />
                {t('demo')}
              </span>
              <small>
                {t(connected ? 'synced' : 'reconnecting')}
                {load.value &&
                  ' · ' +
                    new Date(load.value.at).toLocaleTimeString(
                      lang === 'ta' ? 'ta-IN' : 'en-IN',
                      {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      },
                    )}
              </small>
            </div>
          </div>
          <Notice code={load.error || error} />
          {!load.value ? (
            <p role="status">{t('loading')}</p>
          ) : (
            <>
              {page === 'overview' && (
                <>
                  <section className="metrics">
                    {[
                      'total',
                      'moving',
                      'stopped',
                      'offline',
                      'active',
                      'attention',
                    ].map((k) => (
                      <div className={'metric m-' + k} key={k}>
                        <div>
                          <span>{t(k)}</span>
                          <Icon name={k} size={17} />
                        </div>
                        <strong>{load.value!.summary[k]}</strong>
                        <b />
                      </div>
                    ))}
                  </section>
                  <div className="overview-grid">
                    <FleetMap
                      vehicles={filtered}
                      selected={id}
                      onPick={C}
                      trail={
                        trail.value && trail.value.id === id
                          ? gps(trail.value.history)
                          : []
                      }
                      plan={
                        trail.value && trail.value.id === id
                          ? trail.value.plan
                          : []
                      }
                    />
                    <section className="panel selected">
                      <div className="panel-head">
                        <h2>{t('selected')}</h2>
                        <Icon name="vehicles" size={20} />
                      </div>
                      {v ? (
                        <div className="inset">
                          <span className="eyebrow">{v.unit}</span>
                          <h3>{v.registration}</h3>
                          <Status value={v.status} />
                          <Facts
                            record={v}
                            cols={[
                              'driver',
                              'destination',
                              'speed',
                              'device_at',
                              'distance',
                              'eta_minutes',
                            ]}
                          />
                          <button
                            className="primary wide"
                            onClick={() => detail(id)}
                          >
                            {t('openRecord')} →
                          </button>
                        </div>
                      ) : (
                        <p className="empty">{t('noRecord')}</p>
                      )}
                    </section>
                  </div>
                  <Notice code={trail.error} />
                  <Register {...reg} short />
                  <section className="panel">
                    <div className="panel-head">
                      <h2>{t('activity')}</h2>
                      <button
                        className="text-btn"
                        onClick={() => navigate('inbox')}
                      >
                        {t('viewAll')} →
                      </button>
                    </div>
                    {msgs
                      .filter((m) => !m.ack_at)
                      .slice(0, 3)
                      .map((m) => (
                        <div className="alert-row" key={m.id}>
                          <span className={'signal ' + m.severity}>!</span>
                          <b>{t(m.kind)}</b>
                          <span>{m.registration}</span>
                          <small>{display(lang, 'at', m.event_at)}</small>
                        </div>
                      ))}
                    {!msgs.some((m) => !m.ack_at) && (
                      <p className="empty">{t('noMessages')}</p>
                    )}
                  </section>
                </>
              )}
              {page === 'vehicles' && <Register {...reg} />}
              {page === 'detail' && v && (
                <Detail
                  key={id}
                  v={v}
                  vs={vs}
                  u={u}
                  rev={rev}
                  refresh={refresh}
                  pick={C}
                  msgs={msgs}
                />
              )}
              {page === 'inbox' && (
                <Inbox vs={vs} u={u} msgs={msgs} refresh={refresh} />
              )}
              {page === 'reports' && <Reports u={u} rev={rev} />}
              {page === 'accounts' && u.role === 'admin' && <Admin />}
            </>
          )}
        </div>
      </main>
    </div>
  )
}
function App() {
  const [u, U] = useState<R | null>(null),
    [ready, A] = useState(false),
    [lang, L] = useState<Lang>(
      localStorage.getItem('fleet-lang') === 'ta' ? 'ta' : 'en',
    ),
    [error, E] = useState('')
  const login = (v: R) => {
    U(v)
    L(v.language)
    E('')
  }
  // Login page removed for now: sign in as admin automatically.
  const enter = () =>
    api('auth/me')
      .catch((e) => {
        if (e.message !== 'signedOut') throw e
        return api('auth/login', { username: 'admin', password: 'auto' })
      })
      .then(login)
      .catch((e) => E(e.message))
      .finally(() => A(true))
  useEffect(() => {
    enter()
    const ended = () => {
      U(null)
      enter()
    }
    window.addEventListener('session-ended', ended)
    return () => window.removeEventListener('session-ended', ended)
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang
    localStorage.setItem('fleet-lang', lang)
    document.title = langContext(lang).t('app')
  }, [lang])
  async function change(l: Lang) {
    L(l)
    if (u) {
      try {
        await api('users/me/preferences', { language: l }, 'PUT')
      } catch (e) {
        E(e instanceof Error ? e.message : 'failed')
      }
    } else sessionStorage.setItem('loginLang', '1')
  }
  return (
    <Context.Provider value={langContext(lang)}>
      <Notice code={error} />
      {ready && u ? (
        <Console
          key={u.id}
          u={u}
          change={change}
          logout={() => {
            U(null)
            enter()
          }}
        />
      ) : (
        <p className="empty">{langContext(lang).t('loading')}</p>
      )}
    </Context.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
