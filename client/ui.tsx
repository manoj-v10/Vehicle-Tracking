import React, { useContext, useState, useEffect } from 'react'
import { tr, display, type Lang } from '../shared/strings'
export type R = Record<string, any>
export const Context = React.createContext({
  lang: 'en' as Lang,
  t: (k: string) => k,
})
export const useT = () => useContext(Context)
export async function api<T = any>(
  path: string,
  body?: unknown,
  method?: string,
): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/' + path, {
      method: method || (body === undefined ? 'GET' : 'POST'),
      headers: { 'Content-Type': 'application/json', 'X-Fleet-Request': '1' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  } catch {
    throw Error('failed')
  }
  const data = await res.json()
  if (!res.ok) {
    if (res.status === 401 && path !== 'auth/login')
      window.dispatchEvent(new Event('session-ended'))
    throw Error(data.error || 'failed')
  }
  return data
}
export function useData<T>(load: () => Promise<T>, deps: React.DependencyList) {
  const [value, set] = useState<T>(),
    [error, fail] = useState('')
  useEffect(() => {
    let active = true
    load()
      .then((v) => {
        if (active) {
          set(v)
          fail('')
        }
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, deps)
  return { value, error }
}
export function useAction(refresh?: () => void) {
  const [busy, setBusy] = useState(false),
    [result, set] = useState('')
  return {
    busy,
    result,
    run: async (fn: () => Promise<unknown>) => {
      if (busy) return
      setBusy(true)
      set('')
      try {
        await fn()
        set('saved')
        refresh?.()
      } catch (e) {
        set(e instanceof Error ? e.message : 'failed')
      } finally {
        setBusy(false)
      }
    },
  }
}
export function Notice({ code }: { code?: string }) {
  const { t } = useT()
  return code ? (
    <p className={code === 'saved' ? 'success' : 'error'} role="status">
      {t(code)}
    </p>
  ) : null
}
export function Status({ value }: { value: string }) {
  const { t } = useT()
  return (
    <span className={'pill ' + value}>
      <i />
      {t(value)}
    </span>
  )
}
export function Select({
  label,
  value,
  options,
  onChange,
  labels,
}: {
  label: string
  value: string
  options: string[]
  onChange: (v: string) => void
  labels?: Record<string, string>
}) {
  const { t } = useT()
  return (
    <select
      aria-label={t(label)}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((k) => (
        <option key={k} value={k}>
          {t(labels?.[k] ?? (k || label))}
        </option>
      ))}
    </select>
  )
}
export function Table({
  cols,
  rows,
  onRow,
  empty = 'noRecord',
  pageSize = 12,
}: {
  cols: string[]
  rows: R[]
  onRow?: (row: R) => void
  empty?: string
  pageSize?: number
}) {
  const { t, lang } = useT(),
    [page, setPage] = useState(0),
    last = Math.max(0, Math.ceil(rows.length / pageSize) - 1),
    current = Math.min(page, last)
  return (
    <>
      {rows.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {cols.map((k) => (
                  <th scope="col" key={k}>
                    {t(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows
                .slice(current * pageSize, (current + 1) * pageSize)
                .map((r, i) => (
                  <tr key={r.id || i}>
                    {cols.map((k, j) => (
                      <td key={k}>
                        {onRow && j === 0 ? (
                          <button className="text-btn" onClick={() => onRow(r)}>
                            {display(lang, k, r[k])}
                          </button>
                        ) : k === 'status' ? (
                          <Status value={r[k]} />
                        ) : (
                          display(lang, k, r[k])
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">{t(empty)}</p>
      )}
      {last > 0 && (
        <div className="pager">
          <span>
            {t('page')} {current + 1} {t('of')} {last + 1}
          </span>
          <button disabled={current === 0} onClick={() => setPage(current - 1)}>
            ‹ {t('previous')}
          </button>
          <button
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            {t('next')} ›
          </button>
        </div>
      )}
    </>
  )
}
export function Facts({ record, cols }: { record: R; cols: string[] }) {
  const { t, lang } = useT()
  return (
    <dl className="facts">
      {cols.map((k) => (
        <div key={k}>
          <dt>{t(k)}</dt>
          <dd>{display(lang, k, record[k])}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Download({
  kind,
  params,
}: {
  kind: string
  params: URLSearchParams
}) {
  const { lang, t } = useT(),
    [err, set] = useState('')
  function link(fmt: string) {
    const q = new URLSearchParams(params)
    q.set('format', fmt)
    q.set('lang', lang)
    return '/api/exports/' + kind + '?' + q
  }
  async function print() {
    const frame = document.createElement('iframe')
    frame.className = 'print-frame'
    frame.title = t('pdf')
    frame.src = link('print')
    frame.onload = async () => {
      try {
        if (!frame.contentDocument?.querySelector('table')) throw Error()
        await frame.contentDocument.fonts.ready
        frame.contentWindow?.focus()
        frame.contentWindow?.print()
      } catch {
        set('failed')
      } finally {
        setTimeout(() => frame.remove(), 60000)
      }
    }
    document.body.append(frame)
  }
  return (
    <span className="tools">
      <a className="button" href={link('csv')} download>
        {t('csv')} ↓
      </a>
      <button onClick={print}>{t('pdf')}</button>
      <Notice code={err} />
    </span>
  )
}
export const langContext = (lang: Lang) => ({
  lang,
  t: (s: string) => tr(lang, s),
})
