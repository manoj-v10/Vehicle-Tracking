import React, { useState } from 'react'
import {
  api,
  useData,
  useAction,
  useT,
  Notice,
  Table,
  Select,
  Facts,
  Download,
  Status,
  type R,
} from './ui'
import { FleetMap } from './Map'
import { reportName, display } from '../shared/strings'
import type { Pair } from '../shared/geo'
export const today = () =>
  new Date(Date.now() + 19800000).toISOString().slice(0, 10)
const repTypes = [
  'fleet',
  'trips',
  'speed',
  'offline',
  'tolls',
  'acknowledgements',
]
export const canExport = (u: R) => ['supervisor', 'admin'].includes(u.role)
export const canDispatch = (u: R) => ['dispatcher', 'admin'].includes(u.role)
export const gps = (rows: R[] = []): Pair[] => rows.map((p) => [p.lat, p.lon])
export function Register({
  vs,
  u,
  pick,
  short = false,
  query,
  setQuery,
  status,
  setStatus,
  sort,
  setSort,
}: {
  vs: R[]
  u: R
  pick: (id: string) => void
  short?: boolean
  query: string
  setQuery: (x: string) => void
  status: string
  setStatus: (x: string) => void
  sort: string
  setSort: (x: string) => void
}) {
  const { t } = useT()
  const filtered = vs.filter(
    (v) =>
      (!status || v.status === status) &&
      [v.registration, v.unit, v.driver]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  if (sort === 'speed')
    filtered.sort((a, b) => b.speed - a.speed || a.unit.localeCompare(b.unit))
  if (sort === 'updated')
    filtered.sort((a, b) => +new Date(b.device_at) - +new Date(a.device_at))
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>
          {t('register')} <small>{filtered.length}</small>
        </h2>
        {!short && canExport(u) && (
          <Download
            kind="vehicles"
            params={new URLSearchParams({ q: query, status, sort })}
          />
        )}
      </div>
      <div className="filters">
        <input
          type="search"
          aria-label={t('search')}
          placeholder={t('search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select
          label="allStatus"
          value={status}
          options={['', 'moving', 'stopped', 'offline']}
          onChange={setStatus}
        />
        <Select
          label="sort"
          value={sort}
          options={['unit', 'speed', 'updated']}
          onChange={setSort}
        />
      </div>
      <Table
        key={query + status + sort}
        pageSize={short ? 6 : 15}
        empty="noResults"
        cols={
          short
            ? [
                'unit',
                'registration',
                'driver',
                'status',
                'speed',
                'destination',
                'device_at',
              ]
            : [
                'unit',
                'registration',
                'driver',
                'status',
                'speed',
                'speed_source',
                'started_at',
                'last_stop',
                'stop_seconds',
                'distance',
                'destination',
                'remaining',
                'eta_minutes',
                'toll',
                'device_at',
              ]
        }
        rows={filtered}
        onRow={(r) => pick(r.id)}
      />
    </section>
  )
}
export function Detail({
  v,
  vs,
  u,
  rev,
  refresh,
  pick,
  msgs,
}: {
  v: R
  vs: R[]
  u: R
  rev: number
  refresh: () => void
  pick: (id: string) => void
  msgs: R[]
}) {
  const { t, lang } = useT(),
    [notes, setNotes] = useState(''),
    [view, setView] = useState('events'),
    [evidence, setEvidence] = useState(''),
    [amount, setAmount] = useState(''),
    [paid, setPaid] = useState(''),
    [routes, setRoutes] = useState<R | null>(null)
  const action = useAction(refresh),
    id = v.id
  const data = useData(async () => {
    const [live, history, stops, speedEvents, tolls] = await Promise.all(
      ['live', 'history', 'stops', 'speed-events', 'tolls'].map((k) =>
        api('vehicles/' + id + '/' + k),
      ),
    )
    return { live, history, stops, speedEvents, tolls }
  }, [id, rev])
  const live = data.value?.live,
    history = data.value?.history || [],
    events = live?.events || [],
    record = live?.record || v
  const acts: Record<string, string[]> = {
    CREATED: ['start'],
    STARTED: ['pause', 'complete'],
    PAUSED: ['resume'],
    COMPLETED: ['create'],
  }
  const options = routes?.options || []
  const datasets: Record<string, [string[], R[]]> = {
    events: [['action', 'actor', 'at', 'lat', 'lon', 'notes'], events],
    stops: [
      [
        'started_at',
        'ended_at',
        'last_seen',
        'stop_seconds',
        'rule_kph',
        'rule_seconds',
      ],
      data.value?.stops || [],
    ],
    speedEvents: [['at', 'speed', 'threshold'], data.value?.speedEvents || []],
    gpsHistory: [
      [
        'device_at',
        'received_at',
        'lat',
        'lon',
        'speed',
        'speed_source',
        'source',
      ],
      [...history].reverse(),
    ],
    inbox: [
      ['kind', 'severity', 'event_at', 'body', 'ack_user'],
      msgs
        .filter((m) => m.vehicle_id === id)
        .map((m) => ({
          ...m,
          body: m.kind === 'tripEvent' ? t(m.body) : m.body,
        })),
    ],
  }
  const mutate = (act: string) =>
    action.run(async () => {
      await api(
        act === 'create' ? 'trips' : 'trips/' + record.trip_id + '/' + act,
        { vehicle_id: id, notes },
      )
      setNotes('')
    })
  return (
    <>
      <Notice code={data.error} />
      <div className="panel-head record-title">
        <div>
          <span className="eyebrow">{v.unit}</span>
          <h2>{v.registration}</h2>
        </div>
        <Status value={v.status} />
      </div>
      <div className="detail-grid">
        <FleetMap
          vehicles={vs}
          selected={id}
          onPick={pick}
          plan={live?.plan}
          trail={gps(history)}
          road={options[0]?.geometry}
          focus
        />
        <section className="panel inset">
          <h2>{t('snapshot')}</h2>
          <Facts
            record={record}
            cols={[
              'driver',
              'region',
              'origin',
              'destination',
              'lat',
              'lon',
              'speed',
              'speed_source',
              'device_at',
              'received_at',
              'distance',
              'trip_state',
              'started_at',
              'ended_at',
            ]}
          />
        </section>
      </div>
      <section className="panel inset">
        <h2>{t('trip')}</h2>
        <div className="filters">
          <span className="tag">{t(record.trip_state || 'emptyTrip')}</span>
          {canDispatch(u) && (
            <>
              <input
                maxLength={500}
                aria-label={t('notes')}
                placeholder={t('notes')}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              {(acts[record.trip_state] || ['create']).map((act) => (
                <button
                  key={act}
                  className="primary"
                  disabled={action.busy}
                  onClick={() => mutate(act)}
                >
                  {t(act)}
                </button>
              ))}
            </>
          )}
        </div>
        <Notice code={action.result} />
      </section>
      <section className="panel">
        <div className="tabs">
          {Object.keys(datasets).map((k) => (
            <button
              key={k}
              aria-pressed={view === k}
              onClick={() => setView(k)}
            >
              {t(k)}
            </button>
          ))}
        </div>
        <Table key={view} cols={datasets[view][0]} rows={datasets[view][1]} />
      </section>
      <div className="duo">
        <section className="panel inset">
          <h2>{t('road')}</h2>
          <p>
            {live?.routeEnabled
              ? t('updatedPosition') +
                ': ' +
                display(lang, 'device_at', routes?.position_at)
              : t('routingUnavailable')}
          </p>
          <button
            disabled={!live?.routeEnabled || action.busy}
            onClick={() =>
              action.run(async () =>
                setRoutes(await api('routes/alternatives', { vehicle_id: id })),
              )
            }
          >
            {t('routeCheck')}
          </button>
          {options.map((o: R, i: number) => (
            <p key={i}>
              {t('option')} {i + 1} · {o.km.toFixed(1)} {t('km')} ·{' '}
              {Math.round(o.minutes)} {t('minutes')}
            </p>
          ))}
        </section>
        <section className="panel inset">
          <h2>{t('tollEvidence')}</h2>
          <Table
            cols={['kind', 'at', 'amount', 'currency', 'evidence', 'actor']}
            rows={data.value?.tolls || []}
          />
          {canExport(u) && (
            <details>
              <summary>{t('addEvidence')}</summary>
              <p>{t('tollNote')}</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  action.run(async () => {
                    await api('tolls', {
                      vehicle_id: id,
                      amount: Number(amount),
                      evidence,
                      at: new Date(paid).toISOString(),
                    })
                    setEvidence('')
                    setAmount('')
                    setPaid('')
                  })
                }}
              >
                <label>
                  {t('amount')} (INR)
                  <input
                    type="number"
                    required
                    min=".01"
                    step=".01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                <label>
                  {t('evidence')}
                  <input
                    required
                    maxLength={160}
                    value={evidence}
                    onChange={(e) => setEvidence(e.target.value)}
                  />
                </label>
                <label>
                  {t('receiptTime')}
                  <input
                    type="datetime-local"
                    required
                    value={paid}
                    onChange={(e) => setPaid(e.target.value)}
                  />
                </label>
                <button disabled={action.busy}>{t('save')}</button>
              </form>
            </details>
          )}
        </section>
      </div>
    </>
  )
}
export function Inbox({
  vs,
  u,
  msgs,
  refresh,
}: {
  vs: R[]
  u: R
  msgs: R[]
  refresh: () => void
}) {
  const { t, lang } = useT(),
    [vehicle, setV] = useState(''),
    [sev, setSev] = useState(''),
    [kind, setKind] = useState(''),
    [ack, setAck] = useState(''),
    [date, setDate] = useState(''),
    [msg, setMsg] = useState(''),
    [dest, setDest] = useState(''),
    [channel, setChannel] = useState('inApp'),
    [page, setPage] = useState(0)
  const action = useAction(refresh),
    filtered = msgs.filter(
      (m) =>
        (!vehicle || m.vehicle_id === vehicle) &&
        (!sev || m.severity === sev) &&
        (!kind || m.kind === kind) &&
        (!ack || (ack === 'open') === !m.ack_at) &&
        (!date ||
          new Date(+new Date(m.event_at) + 19800000)
            .toISOString()
            .startsWith(date)),
    )
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / 12) - 1),
  )
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>
            {t('inbox')} <small>{filtered.length}</small>
          </h2>
        </div>
        <div className="filters">
          <select
            aria-label={t('vehicle')}
            value={vehicle}
            onChange={(e) => {
              setV(e.target.value)
              setPage(0)
            }}
          >
            <option value="">{t('allVehicles')}</option>
            {vs.map((v) => (
              <option value={v.id} key={v.id}>
                {v.unit}
              </option>
            ))}
          </select>
          <Select
            label="allSeverity"
            value={sev}
            options={['', 'high', 'notice', 'info']}
            onChange={setSev}
          />
          <Select
            label="allTypes"
            value={kind}
            options={[
              '',
              'speedEvent',
              'longStop',
              'offline',
              'dispatchNote',
              'tripEvent',
            ]}
            onChange={setKind}
          />
          <Select
            label="allAck"
            value={ack}
            options={['', 'open', 'acknowledged']}
            onChange={setAck}
          />
          <input
            type="date"
            aria-label={t('date')}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <Notice code={action.result} />
        {!filtered.length && <p className="empty">{t('noMessages')}</p>}
        {filtered.slice(current * 12, current * 12 + 12).map((m) => (
          <article className="message" key={m.id}>
            <div className={'signal ' + m.severity}>!</div>
            <div>
              <div className="message-title">
                {t(m.kind)} <span>{m.registration}</span>
              </div>
              <small>
                {t(m.severity)} · {display(lang, 'at', m.event_at)}
              </small>
              {m.body && <p>{m.kind === 'tripEvent' ? t(m.body) : m.body}</p>}
              <details>
                <summary>{t('more')}</summary>
                <Facts
                  record={m}
                  cols={[
                    'created_at',
                    'event_at',
                    'channel',
                    'recipient',
                    'delivery',
                    'ack_user',
                    'ack_at',
                  ]}
                />
              </details>
            </div>
            {m.ack_at ? (
              <span className="tag">{t('acknowledged')}</span>
            ) : (
              <button
                disabled={action.busy}
                onClick={() =>
                  action.run(() => api('messages/' + m.id + '/acknowledge', {}))
                }
              >
                {t('ack')}
              </button>
            )}
          </article>
        ))}
        {filtered.length > 12 && (
          <div className="pager">
            <button disabled={!current} onClick={() => setPage(current - 1)}>
              {t('previous')}
            </button>
            <span>
              {current + 1} / {Math.ceil(filtered.length / 12)}
            </span>
            <button
              disabled={(current + 1) * 12 >= filtered.length}
              onClick={() => setPage(current + 1)}
            >
              {t('next')}
            </button>
          </div>
        )}
      </section>
      {canDispatch(u) && (
        <section className="panel inset">
          <h2>{t('send')}</h2>
          <form
            className="filters"
            onSubmit={(e) => {
              e.preventDefault()
              action.run(async () => {
                await api('messages', {
                  vehicle_id: dest || vs[0]?.id,
                  body: msg,
                  channel,
                })
                setMsg('')
              })
            }}
          >
            <select
              aria-label={t('vehicle')}
              value={dest || vs[0]?.id || ''}
              onChange={(e) => setDest(e.target.value)}
            >
              {vs.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.unit}
                </option>
              ))}
            </select>
            <Select
              label="channel"
              value={channel}
              options={['inApp', 'mockSms', 'mockWhatsApp']}
              onChange={setChannel}
            />
            <input
              required
              maxLength={500}
              value={msg}
              aria-label={t('body')}
              placeholder={t('body')}
              onChange={(e) => setMsg(e.target.value)}
            />
            <button className="primary" disabled={action.busy}>
              {t('send')}
            </button>
          </form>
        </section>
      )}
    </>
  )
}
export function Reports({ u, rev }: { u: R; rev: number }) {
  const { t } = useT(),
    [kind, K] = useState('fleet'),
    [period, P] = useState('day'),
    [date, D] = useState(today)
  const params = new URLSearchParams({ date, period })
  const result = useData(
    () => api('reports/' + kind + '?' + params),
    [kind, period, date, rev],
  )
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{t(reportName(kind))}</h2>
        {canExport(u) && <Download kind={kind} params={params} />}
      </div>
      <div className="filters">
        <Select
          label="reportType"
          value={kind}
          options={repTypes}
          labels={{ speed: 'speedReport', offline: 'offlineReport' }}
          onChange={K}
        />
        <Select
          label="period"
          value={period}
          options={['day', 'month']}
          onChange={P}
        />
        <input
          type="date"
          aria-label={t('date')}
          value={date}
          onChange={(e) => {
            if (e.target.value) D(e.target.value)
          }}
        />
        <span className="muted">{t('tz')}</span>
      </div>
      <Notice code={result.error} />
      {result.value?.kind === kind && (
        <Table
          key={kind + date + period}
          cols={result.value.columns}
          rows={result.value.rows}
        />
      )}
    </section>
  )
}
export function Admin() {
  const { t } = useT(),
    [rev, R] = useState(0),
    [role, S] = useState('dispatcher'),
    [region, G] = useState('allRegions'),
    [name, N] = useState(''),
    [pass, P] = useState('')
  const action = useAction(() => R((x) => x + 1)),
    users = useData(() => api('admin/users'), [rev]),
    audit = useData(() => api('admin/audit'), [rev])
  return (
    <>
      <section className="panel inset">
        <h2>{t('addUser')}</h2>
        <form
          className="account-form"
          onSubmit={(e) => {
            e.preventDefault()
            action.run(async () => {
              await api('admin/users', {
                username: name,
                password: pass,
                role,
                region,
              })
              N('')
              P('')
            })
          }}
        >
          <label>
            {t('userName')}
            <input
              required
              pattern="[a-z0-9][a-z0-9.\-]{2,39}"
              title={t('userHint')}
              value={name}
              onChange={(e) => N(e.target.value)}
            />
          </label>
          <label>
            {t('newPassword')}
            <input
              required
              type="password"
              autoComplete="new-password"
              placeholder={t('passwordRule')}
              minLength={12}
              maxLength={128}
              value={pass}
              onChange={(e) => P(e.target.value)}
            />
          </label>
          <label>
            {t('role')}
            <Select
              label="role"
              value={role}
              options={['dispatcher', 'supervisor', 'admin']}
              onChange={(r) => {
                S(r)
                if (r === 'admin') G('allRegions')
              }}
            />
          </label>
          <label>
            {t('region')}
            <Select
              label="region"
              value={region}
              options={
                role === 'admin'
                  ? ['allRegions']
                  : ['allRegions', 'north', 'central', 'west', 'south']
              }
              onChange={G}
            />
          </label>
          <button className="primary" disabled={action.busy}>
            {t('addUser')}
          </button>
        </form>
        <Notice code={action.result} />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>{t('accounts')}</h2>
        </div>
        <Notice code={users.error} />
        <Table
          cols={['userName', 'role', 'region']}
          rows={(users.value || []).map((r: R) => ({
            ...r,
            userName: r.username,
          }))}
        />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>{t('audit')}</h2>
        </div>
        <Notice code={audit.error} />
        <Table
          cols={['at', 'actor', 'action', 'entity']}
          rows={audit.value || []}
        />
      </section>
    </>
  )
}
