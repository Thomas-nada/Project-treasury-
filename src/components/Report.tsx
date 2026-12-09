import { useEffect, useState } from 'react'
import { fmtDate } from '../lib/format'

/** What was read out of one delivery report file. */
export interface Report {
  status: 'ok' | 'view-only' | 'private' | 'folder' | 'unreachable' | 'unreadable' | 'no-text' | 'not-text' | 'too-large'
  kind?: string
  /** 'viewer' when the file cannot be downloaded and was read from the public on-screen view. */
  via?: 'viewer' | 'hand'
  /** Set when the link is a folder: the file in it that this extract comes from. */
  folder?: { file: string; url: string; of: number }
  /** Label for a hand-read extract. */
  heading?: string
  pages?: number
  words?: number
  /** The opening of the report, for reports that are not the standard form. */
  excerpt?: string
  /** The answers given on Intersect's Milestone Acceptance Form. */
  form?: { criteriaMet?: string; quality?: string; summary?: string; assurer?: string; signed?: number; assured?: number }
}

type Reports = Record<string, Report>
let loaded: Reports | undefined
let loading: Promise<Reports> | undefined

/** The report extracts are large, so they load on demand, once. */
export function useReports(): Reports | undefined {
  const [reports, setReports] = useState(loaded)
  useEffect(() => {
    if (loaded) return
    loading ??= import('../data/reports.json').then((m) => (loaded = m.default as Reports))
    let live = true
    loading.then((r) => live && setReports(r)).catch(() => {})
    return () => { live = false }
  }, [])
  return reports
}

const UNREAD: Partial<Record<Report['status'], string>> = {
  'view-only': 'The owner of this file allows viewing but not downloading, and it could not be read on screen. Open the link to read it.',
  private: 'This file is not open to the public, so its contents could not be read.',
  folder: 'This link is a folder of files, not a single report.',
  'no-text': 'This file is a scan or image, so its text could not be read.',
  'not-text': 'This file is an image, not a written report.',
  unreachable: 'This file could not be downloaded when the site was last updated.',
}

const size = (r: Report) => [r.pages && `${r.pages} page${r.pages === 1 ? '' : 's'}`, r.words && `${r.words.toLocaleString('en')} words`].filter(Boolean).join(', ')

/** What a delivery report says, in the recipient's own words. */
export function ReportView({ report }: { report: Report | undefined }) {
  if (!report) return null
  if (report.status !== 'ok') return UNREAD[report.status] ? <p className="report-note">{UNREAD[report.status]}</p> : null
  const f = report.form
  const lead = f?.summary ?? f?.criteriaMet ?? report.excerpt
  if (!lead) return null
  const rest = f ? [
    f.summary && f.criteriaMet && ['How the criteria were met', f.criteriaMet],
    f.quality && ['Quality and testing', f.quality],
    f.assurer && ['Reviewer’s comments', f.assurer],
  ].filter(Boolean) as [string, string][] : []
  return (
    <details className="report">
      <summary>
        <span className="report-lead">{lead}</span>
        <span className="more">Read the report extract</span>
      </summary>
      <p><i>{f ? (f.summary ? 'What the recipient reported' : 'How the criteria were met') : report.heading ?? 'The report opens with'}</i>{lead}</p>
      {rest.map(([label, text]) => <p key={label}><i>{label}</i>{text}</p>)}
      <p className="report-foot">
        {f ? 'Taken from the recipient’s Milestone Acceptance Form' : 'Taken from the linked file'}{size(report) && ` (${size(report)})`}.
        {f?.signed && ` Signed by the recipient ${fmtDate(f.signed)}.`}
        {f?.assured && ` Signed off by Intersect delivery assurance ${fmtDate(f.assured)}.`}
        {report.folder && <> The link is a folder of {report.folder.of} files. This is from <a href={report.folder.url} target="_blank" rel="noreferrer">{report.folder.file}</a>, picked by its name.</>}
        {report.via === 'hand' && ' This file has no readable text, so it was read by eye and summarised.'}
        {report.via === 'viewer' && ' The owner has switched off downloads for this file, so it was read from the public on-screen view.'}
        {' '}Long answers are shortened. The linked file is the full record.
      </p>
    </details>
  )
}
