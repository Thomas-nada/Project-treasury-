// Reads the delivery reports that milestones link to and keeps a short extract of each.
//
//   npm run reports
//
// Reports are files on Google Drive or IPFS, mostly PDFs. For each one this script
// records what kind of file it is, how long it is, and the opening of its text, so the
// site can show what was handed in and not only that a link exists.
//
// Results are cached in src/data/reports.json, keyed by the link. A link that was read
// once is not read again (`npm run reports -- --all` reads everything again). Needs `pdftotext` (poppler-utils) and `unzip` for PDFs and
// Word files; without them those files are recorded as unreadable and retried next run.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FOLDER_REPORTS, HAND_READ_REPORTS } from './lib/sources.mjs'

const OUT = new URL('../src/data/reports.json', import.meta.url)
const SNAPSHOT = new URL('../src/data/snapshot.json', import.meta.url)
const IPFS_GATEWAYS = ['https://ipfs.blockfrost.dev/ipfs/', 'https://dweb.link/ipfs/', 'https://gateway.pinata.cloud/ipfs/', 'https://ipfs.io/ipfs/']
const MAX_BYTES = 60e6
const EXCERPT = 600
const RETRY = new Set(['unreachable', 'unreadable', 'view-only'])

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function get(url) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(90_000), headers: { 'user-agent': 'treasury-tracker' } })
  if (!res.ok) return { status: res.status }
  const buf = Buffer.from(await res.arrayBuffer())
  return { status: 200, buf, type: res.headers.get('content-type') ?? '' }
}

/** The places a link can be downloaded from, or the reason it cannot. */
function plan(raw) {
  let url = raw.trim()
  const wrapped = url.match(/google\.com\/url\?q=([^&]+)/)
  if (wrapped) url = decodeURIComponent(wrapped[1])
  if (/drive\.google\.com\/drive\/.*folders\//.test(url)) return { skip: 'folder' }
  const doc = url.match(/docs\.google\.com\/(document|presentation|spreadsheets)\/d\/([\w-]+)/)
  if (doc) return { urls: [`https://docs.google.com/${doc[1]}/d/${doc[2]}/export?format=${doc[1] === 'spreadsheets' ? 'csv' : 'pdf'}`] }
  const file = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/) ?? url.match(/drive\.google\.com\/.*[?&]id=([\w-]+)/)
  if (file) return { urls: [`https://drive.usercontent.google.com/download?id=${file[1]}&export=download&confirm=t`, `https://drive.google.com/uc?export=download&id=${file[1]}`] }
  const ipfs = url.match(/^ipfs:\/\/(.+)$/) ?? url.match(/\/ipfs\/(.+)$/)
  if (ipfs) return { urls: IPFS_GATEWAYS.map((g) => g + ipfs[1]) }
  if (/^https?:\/\//.test(url)) return { urls: [url] }
  return { skip: 'unreachable' }
}

function kindOf(buf, type) {
  const head = buf.subarray(0, 8).toString('latin1')
  if (head.startsWith('%PDF')) return 'pdf'
  if (head.startsWith('PK')) {
    const names = buf.toString('latin1')
    if (names.includes('word/document.xml')) return 'docx'
    if (names.includes('ppt/slides/')) return 'pptx'
    if (names.includes('xl/workbook.xml')) return 'xlsx'
    return 'zip'
  }
  if (/^\x89PNG|^\xff\xd8\xff|^GIF8/.test(head)) return 'image'
  if (/html/.test(type) || /^\s*<(!doctype|html)/i.test(buf.subarray(0, 200).toString())) return 'html'
  if (/json/.test(type)) return 'json'
  if (/text|markdown|csv/.test(type) || !buf.subarray(0, 2000).includes(0)) return 'text'
  return 'other'
}

const xmlText = (xml) => xml.replace(/<\/(w:p|a:p)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")

function extract(kind, buf) {
  const dir = mkdtempSync(join(tmpdir(), 'report-'))
  const path = join(dir, 'file')
  try {
    writeFileSync(path, buf)
    if (kind === 'pdf') {
      const text = execFileSync('pdftotext', ['-q', '-l', '40', path, '-'], { maxBuffer: 64e6 }).toString()
      let pages
      try { pages = Number(execFileSync('pdfinfo', [path]).toString().match(/Pages:\s+(\d+)/)?.[1]) || undefined } catch { /* length stays unknown */ }
      return { text, pages }
    }
    if (kind === 'docx') return { text: xmlText(execFileSync('unzip', ['-p', path, 'word/document.xml'], { maxBuffer: 64e6 }).toString()) }
    if (kind === 'pptx') {
      const xml = execFileSync('unzip', ['-p', path, 'ppt/slides/slide*.xml'], { maxBuffer: 64e6 }).toString()
      return { text: xmlText(xml), pages: (buf.toString('latin1').match(/ppt\/slides\/slide\d+\.xml/g) ?? []).length / 2 || undefined }
    }
    if (kind === 'html') return { text: buf.toString().replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ') }
    if (kind === 'text' || kind === 'json') return { text: buf.toString() }
    return { text: '' }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The opening of the report as running text: cover-page fragments and tables of contents are skipped. */
function excerpt(text) {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim())
  const paras = []
  let cur = []
  for (const l of [...lines, '']) {
    if (l) cur.push(l)
    else if (cur.length) { paras.push(cur.join(' ')); cur = [] }
  }
  const prose = (p) => p.length >= 120 && p.split(' ').length >= 18 && !/\.{4,}|…{2,}/.test(p) && (p.match(/[a-z]/g)?.length ?? 0) / p.length > 0.6
  const start = paras.findIndex(prose)
  if (start < 0) return ''
  let out = ''
  for (const p of paras.slice(start)) {
    if (!prose(p) && out) break
    out += (out ? ' ' : '') + p
    if (out.length >= EXCERPT) break
  }
  if (out.length <= EXCERPT) return out
  const cut = out.slice(0, EXCERPT)
  const sentence = cut.lastIndexOf('. ')
  return sentence > EXCERPT * 0.5 ? cut.slice(0, sentence + 1) : cut.replace(/\s\S*$/, '') + '…'
}

const FORM_PARTS = [
  ['name', 'Milestone Name(s)'],
  ['description', 'Milestone Description'],
  ['criteriaMet', 'Acceptance Criteria Met'],
  ['quality', 'Quality & Testing'],
  ['summary', 'Public Communication Summary'],
  ['signatures', 'Signature Authorization'],
  ['assurer', 'Third Party Assurer Comments'],
  ['assurance', 'Intersect Delivery Assurance'],
]
const FORM_LIMITS = { criteriaMet: 600, quality: 400, summary: 900, assurer: 500 }

const usDate = (t) => {
  const m = t?.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/)
  if (!m) return undefined
  // Forms are dated the American way. A date that is not in the past was read wrongly: leave it out.
  const at = Date.UTC(+m[3], +m[1] - 1, +m[2])
  return +m[1] <= 12 && at > Date.UTC(2025, 0, 1) && at < Date.now() ? at : undefined
}

const trimTo = (t, max) => {
  const flat = t.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max)
  const sentence = cut.lastIndexOf('. ')
  return sentence > max * 0.5 ? cut.slice(0, sentence + 1) : cut.replace(/\s\S*$/, '') + '…'
}

/**
 * Most reports are Intersect's Milestone Acceptance Form, which has fixed headings.
 * Returns what the recipient wrote under each, and when it was signed off.
 * People's names in the signature block are not kept.
 */
function acceptanceForm(text) {
  if (!/Milestone Acceptance Form/.test(text)) return null
  const clean = text
    .replace(/[\u200b\u200c\u200d\ufeff\f]/g, '')
    .replace(/^Docusign Envelope ID:.*$/gim, '')
    .replace(/^Intersect Milestone Acceptance Form\s*$/gim, '')
  const found = []
  let from = 0
  for (const [key, heading] of FORM_PARTS) {
    const at = clean.indexOf('\n' + heading, from)
    if (at < 0) continue
    found.push({ key, start: at + heading.length + 1, at })
    from = at + heading.length
  }
  const part = (key) => {
    const i = found.findIndex((f) => f.key === key)
    return i < 0 ? '' : clean.slice(found[i].start, found[i + 1]?.at ?? clean.length)
  }
  const form = {}
  for (const [key, max] of Object.entries(FORM_LIMITS)) {
    // The signature block under the reviewer's comments names people: stop before it.
    const t = trimTo(part(key).split(/Third Party Assurer Signature|Signed on behalf of/)[0], max)
    if (t.length > 3 && !/^(n\/?a|none|-)$/i.test(t)) form[key] = t
  }
  // The milestone's name as the recipient wrote it. Contracts often hold only "Milestone 3".
  const name = part('name').replace(/Number\(s\)/i, '').split(/Deliverables?:/)[0].replace(/\s+/g, ' ').replace(/^[&\s]+|[&\s]+$/g, '').trim()
  if (name.length > 3 && name.length <= 160) form.name = name
  const signed = usDate(part('signatures'))
  const assured = usDate(part('assurance'))
  if (signed) form.signed = signed
  if (assured) form.assured = assured
  return Object.keys(form).length ? form : null
}

let browser
/**
 * The text Google Drive's public viewer displays for a file, read by opening the page
 * and scrolling through it like a reader would. Needs Playwright; returns null without it.
 */
async function viewed(id) {
  if (!id) return null
  try {
    // One browser shared by all workers: keep the promise, not the result.
    browser ??= createRequire(import.meta.url)('playwright').chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {})
    await browser
  } catch { return null }
  const page = await (await browser).newPage({ viewport: { width: 1100, height: 1500 } })
  try {
    await page.goto(`https://drive.google.com/file/d/${id}/view`, { waitUntil: 'networkidle', timeout: 60_000 }).catch(() => {})
    await page.waitForTimeout(2500)
    let last = -1
    for (let i = 0; i < 60; i++) {
      await page.mouse.move(550, 800)
      await page.mouse.wheel(0, 1350)
      await page.waitForTimeout(800)
      const pos = await page.evaluate(() => Math.max(...[...document.querySelectorAll('*')].map((e) => e.scrollTop)))
      if (pos === last) break
      last = pos
    }
    const all = await page.evaluate(() => document.body.innerText)
    const start = all.search(/Page 1 of \d+/)
    if (start < 0) return null
    const pages = Number(all.match(/Page 1 of (\d+)/)[1])
    return { text: all.slice(start).replace(/^Page \d+ of \d+$/gm, ''), pages }
  } catch { return null } finally { await page.close() }
}

async function read(raw) {
  const picked = FOLDER_REPORTS[raw.trim()]
  if (picked) {
    const r = await read(picked.url)
    return r.status === 'ok' ? { ...r, folder: picked } : { status: 'folder' }
  }
  const p = plan(raw)
  if (p.skip) return { status: p.skip }
  let denied = false
  for (const url of p.urls) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let r
      try { r = await get(url) } catch { r = { status: 0 } }
      if (r.status === 200) {
        if (r.buf.length > MAX_BYTES) return { status: 'too-large', bytes: r.buf.length }
        const kind = kindOf(r.buf, r.type)
        const google = /google\.com/.test(url)
        if (kind === 'html' && google) {
          const page = r.buf.toString()
          // The owner lets anyone view the file but has switched off downloads.
          // Read what the public viewer shows on screen instead, if a browser is available.
          if (/Can(&#39;|')t download file|permission to download/i.test(page)) {
            const shown = await viewed(url.match(/id=([\w-]+)/)?.[1])
            if (!shown) return { status: 'view-only' }
            const form = acceptanceForm(shown.text)
            const text = form ? '' : excerpt(shown.text.replace(/\n\n/g, '\n'))
            if (!form && !text) return { status: 'view-only' }
            return { status: 'ok', kind: 'pdf', via: 'viewer', ...(shown.pages ? { pages: shown.pages } : {}), words: shown.text.split(/\s+/).filter(Boolean).length, ...(text ? { excerpt: text } : {}), ...(form ? { form } : {}) }
          }
          if (/accounts\.google\.com|ServiceLogin|You need access|Sign in/i.test(page)) { denied = true; break }
          break // an interstitial, not the file: try the next address
        }
        let got = { text: '' }
        let status = 'ok'
        try { got = extract(kind, r.buf) } catch { status = 'unreadable' }
        const words = got.text.split(/\s+/).filter(Boolean).length
        const form = acceptanceForm(got.text)
        const text = form ? '' : excerpt(got.text)
        if (status === 'ok' && !text && !form) status = ['pdf', 'docx', 'pptx', 'html', 'text'].includes(kind) ? 'no-text' : 'not-text'
        return { status, kind, ...(got.pages ? { pages: got.pages } : {}), ...(words ? { words } : {}), ...(text ? { excerpt: text } : {}), ...(form ? { form } : {}) }
      }
      if (r.status === 401 || r.status === 403) { denied = true; break }
      if (r.status === 404 || r.status === 410) break
      await sleep(1500 * (attempt + 1))
    }
  }
  return { status: denied ? 'private' : 'unreachable' }
}

const snapshot = JSON.parse(readFileSync(SNAPSHOT))
const cache = existsSync(OUT) ? JSON.parse(readFileSync(OUT)) : {}
const links = [...new Set(snapshot.projects.flatMap((p) => p.milestones.flatMap((m) => m.evidence.map((e) => e.url))))]
const all = process.argv.includes('--all')
const todo = links.filter((u) => all || !cache[u] || RETRY.has(cache[u].status) || (cache[u].status === 'folder' && FOLDER_REPORTS[u.trim()]))
console.log(`${links.length} report links, ${todo.length} to read`)

let next = 0
await Promise.all(Array.from({ length: 3 }, async () => {
  while (next < todo.length) {
    const url = todo[next++]
    cache[url] = await read(url)
    if (next % 20 === 0) console.log(`  ${next}/${todo.length}`)
  }
}))

// Files without readable text that were read by eye instead.
for (const [url, r] of Object.entries(HAND_READ_REPORTS)) if (cache[url]) cache[url] = { status: 'ok', via: 'hand', ...r }
const kept = Object.fromEntries(links.sort().map((u) => [u, cache[u]]))
await (await browser?.catch(() => null))?.close()
writeFileSync(OUT, JSON.stringify(kept, null, 1) + '\n')
const tally = {}
for (const r of Object.values(kept)) tally[r.status] = (tally[r.status] ?? 0) + 1
console.log('done:', tally)
