import { display, tr, reportName, type Lang } from '../shared/strings'
import type { Row } from './db'
export function exportText(
  lang: Lang,
  kind: string,
  cols: string[],
  rows: Row[],
  format: string,
  period: string,
) {
  const matrix = [
    cols.map((k) => tr(lang, k)),
    ...rows.map((row) => cols.map((k) => display(lang, k, row[k]))),
  ]
  if (format === 'csv') {
    matrix.forEach((row, index) => row.push(tr(lang, index === 0 ? 'source' : 'simulated')))
    const escape = (s: string) =>
      '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
    return '\uFEFF' + matrix.map((r) => r.map(escape).join(',')).join('\r\n')
  }
  const html = (s: string) =>
    s.replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c]!,
    )
  const title = html(tr(lang, reportName(kind))),
    cell = (tag: string, s: string) =>
      '<' + tag + '>' + html(s) + '</' + tag + '>'
  return (
    '<!doctype html><html lang="' +
    lang +
    '"><meta charset="utf-8"><title>' +
    title +
    '</title><link rel="stylesheet" href="/app.css"><style>@page{size:A4 landscape;margin:10mm}body{margin:15px;background:white;color:#172e30;font-family:Inter,"Noto Sans Tamil",sans-serif}h1{font-size:22px}table{width:100%;border-collapse:collapse}td,th{font-size:9px;padding:5px;border:1px solid #cbd8d5;white-space:normal}tr{break-inside:avoid}thead{display:table-header-group}</style><h1>' +
    title +
    '</h1><p>' +
    html(tr(lang, 'demo') + ' · ' + tr(lang, 'tz') + ' · ' + period) +
    '</p><table><thead><tr>' +
    matrix[0].map((s) => cell('th', s)).join('') +
    '</tr></thead><tbody>' +
    matrix
      .slice(1)
      .map((r) => '<tr>' + r.map((s) => cell('td', s)).join('') + '</tr>')
      .join('') +
    '</tbody></table></html>'
  )
}
