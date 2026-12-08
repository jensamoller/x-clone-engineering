#!/usr/bin/env node
/**
 * Local board server: serves board.html and lets people AND tools write to the board.
 *
 *   pnpm board          (in src/frontend) start it: http://localhost:4000, or the next free port;
 *                       Ctrl+C stops it. Same as `node board-server.mjs` from the repo root.
 *   node board-server.mjs --stop     stop a board running in the background (no terminal to Ctrl+C)
 *   node board-server.mjs --port 4100 --root <dir>   (other port / another repo copy)
 *
 * Without it, board.html still opens straight from disk, read-only.
 *
 * API (JSON, 127.0.0.1 only):
 *   GET  /api/health                         { ok, board: true, port, root, version, pid }
 *   GET  /api/board                          the full board (same data as docs/tracker/board-data.js)
 *   POST /api/items                          { key?, type, title, description?, acceptanceCriteria?, parent?,
 *        source?, dependsOn? } → the saved item. No key: a new item in New with the next key. A key:
 *        an update of title, description, acceptanceCriteria, parent, source and dependsOn only
 *        (never status, comments or design). This is how /sync-to-board saves items while the server
 *        runs, so a sync and the factory's moves never overwrite each other.
 *   POST /api/items/:key/comments            { author, role?, body, attachments? } → the saved comment
 *   POST /api/items/:key/status              { status, role, from?, author?, comment? } → the updated item
 *        status is one of: New, Ready for Approval, Ready for Dev, In Progress, In Review, In QA, In Acceptance, Done
 *        role decides which moves are allowed (the board and the skills use the same rules):
 *          Designer   New <-> Ready for Approval (the board also moves a story there when its design is saved)
 *          Developer  New, Ready for Dev (out of it, never into it), In Progress, In Review
 *          QA         In Review, In QA, In Acceptance, and push back to In Progress
 *          PO         Ready for Approval <-> Ready for Dev (approve for development), In Acceptance <->
 *                     Done (accept), push back to Ready for Dev (the factory takes it again) or In
 *                     Progress, and send a story back (Ready for Approval -> New, with what to change and
 *                     "scope": "story" or "epic"; where the repo has factory.mjs, the board runs /rework
 *                     on it by itself, and the story returns to Ready for Approval marked with what changed)
 *
 * The factory (where the repo has factory.mjs and .claude/factory-settings.json): every story a PO moves
 * to Ready for Dev is built by itself, up to BOARD_FACTORY_SLOTS (2) at once, one per epic. The first
 * builds in this checkout; another epic's story builds in a git worktree the board makes next to it
 * (../<repo>-<epic>, branch factory/<epic>, with its own dev server on 5174+), from this checkout's last
 * commit plus its uncommitted docs and settings. The epic keeps that worktree for its later stories;
 * merging its branch back is a person's job. docs/tracker/worktrees.json lists them.
 *        A push back needs a comment (the reason), saved with the move. `from` is the column the
 *        caller expects the item to be in: if someone moved it since, the move is refused (409).
 *        Without a role (older tools) any move is allowed except to Ready for Dev and to Done, which
 *        only a PO makes.
 *        An epic's status can't be set: it follows its stories.
 *   POST /api/items/:key/attachments?name=…  raw file body → { path } under docs/qa/<KEY>/
 *   PUT  /api/items/:key/design   {note?, screens: [{title, html, images?}]}  → the ticket's design
 *        (from /design: paths under docs/designs/, the HTML must exist; replaces the old one)
 *
 * Timing (how long each step takes, for the board's run pipeline and Metrics view):
 *   GET  /api/timing                         { now, version, timing }: every ticket's moves with times,
 *        when each discovery file (docs/ideas, prds, epics, stories, designs) first appeared, and the
 *        runs. Reading it also notices changes made straight in the files (a sync, a new idea file).
 *        Several runs can go at once (two features, two factories): each has an id and a slug, and
 *        a story belongs to the run it was stamped with when it first moved to In Progress.
 *   POST /api/run                            { name, slug? } → starts a run (the clock for one pipeline).
 *        .claude/hooks/run-clock.mjs calls it when a prompt contains /discovery, so nobody has to.
 *   POST /api/items/:key/stats               { seconds, costUsd?, turns?, refusals?, label? } → a factory
 *        run's numbers (refusals: commands the allowlist refused)
 *   GET  /api/runs                           saved runs, oldest first
 *   POST /api/runs                           { name, summary, runId?, auto? } → saves a run to docs/tracker/runs/.
 *        The board saves the current run by itself when its story is accepted (auto: saved once).
 *   Timing lives in docs/tracker/timing.json and docs/tracker/runs/, next to the board data, never
 *   inside it, so a sync can't drop it. Both are this machine's measurements: gitignored.
 *
 * The factory (repos with factory.mjs, i.e. the large codebase): the board starts it by itself. When a
 * story is in Ready for Dev (a PO approved it), its "Depends on" stories are Done, and no factory is
 * running in this checkout, the board claims it (Ready for Dev → In Progress, as Developer "factory")
 * and runs `node factory.mjs <KEY>`, one story at a time. Its output goes to this terminal and to
 * docs/tracker/factory-logs/<KEY>-<time>.log. It needs .claude/factory-settings.json (the allowlist,
 * Step 17); without it, or with BOARD_FACTORY=off, nothing starts. Stopping the board doesn't stop a
 * factory that's running: a restarted board sees it (docs/tracker/factory.json) and waits for it.
 *   POST /api/watchers                       { epic? } → a `factory.mjs --watch` in another checkout (a
 *        worktree) builds that epic's stories (or every epic's, without one); the board leaves them to it
 *        while it keeps reporting in (every few seconds).
 *   POST /api/items/:key/factory             { code?, subtype?, result?, log? } → how a factory run on that story
 *        ended (factory.mjs sends it; the board also notices a factory that died without sending it).
 *        If the story is still In Progress, the run stopped: the board moves it back to New, posts the
 *        factory's last message as a comment and marks the card "Factory stopped", so a stopped run
 *        never looks like a slow one. Fix what it says, then drag it to Ready for Dev to run it again.
 *   GET  /api/timing also returns `factory`: { auto, off, running: {key, pid, started, log, quietMs}, watchers }.
 *
 * Step logs (what the board's assembly line shows when you click a station):
 *   POST /api/sessions                       { id, path } → a Claude Code session's transcript (the run-clock
 *        hook sends it on every prompt), read for the discovery and design steps
 *   GET  /api/steplog?source=session|factory&key=XC-n&from=<ms>&to=<ms>&file=docs/...  → one step's log:
 *        { events, todos, agents, files, tests, outline }. factory: the events factory.mjs saved for that
 *        story (docs/tracker/factory-logs/<KEY>-*.events.jsonl); session: the registered transcripts. Only
 *        events between from and to. file: a discovery file whose headings and requirement IDs to list.
 *
 * Every write re-reads docs/tracker/board-data.js, applies one change and atomically replaces the
 * file, one write at a time — so humans on the board and AI tools never overwrite each other.
 * Plain Node, no dependencies.
 */
import http from "node:http"
import { spawn } from "node:child_process"
import fs from "node:fs"
import fsp from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

// Bump when the API changes. The board page and the run-clock hook compare it with what they expect,
// so a server left running from an older checkout is noticed instead of silently 404ing.
const BOARD_VERSION = "2026-12-08.close"

const args = process.argv.slice(2)
const argValue = (name) => {
  const i = args.indexOf(name)
  return i !== -1 ? args[i + 1] : undefined
}

const ROOT = path.resolve(argValue("--root") ?? path.dirname(fileURLToPath(import.meta.url)))
const DATA_FILE = path.join(ROOT, "docs", "tracker", "board-data.js")
const QA_DIR = path.join(ROOT, "docs", "qa")
const STATE_FILE = path.join(ROOT, ".board-server.json")
const TIMING_FILE = path.join(ROOT, "docs", "tracker", "timing.json")
const RUNS_DIR = path.join(ROOT, "docs", "tracker", "runs")
// Discovery's outputs, in pipeline order. A file's first appearance marks the end of its stage.
const WATCHED = ["docs/ideas", "docs/prds", "docs/epics", "docs/stories", "docs/designs"]
const FIRST_PORT = Number(argValue("--port") ?? process.env.BOARD_PORT ?? 4000)
const STATUSES = ["New", "Ready for Approval", "Ready for Dev", "In Progress", "In Review", "In QA", "In Acceptance", "Done"]
// Who may move a ticket where. board.html has the same table; keep them identical.
// Ready for Approval: the story is designed (the board moves it there when its design is saved, or a
// Designer does). Ready for Dev is the PO's approval: only a PO moves a story into it, from Ready for
// Approval, and the factory (a Developer) picks it up from there. Engineering's skills start from New.
const ROLE_COLUMNS = {
  Designer: ["New", "Ready for Approval"],
  Developer: ["New", "Ready for Dev", "In Progress", "In Review"],
  QA: ["In Review", "In QA", "In Acceptance"],
  PO: ["Ready for Approval", "Ready for Dev", "In Acceptance", "Done"],
}
// The PO's two decisions: approve (Ready for Approval <-> Ready for Dev), accept (In Acceptance <-> Done).
const PO_PAIRS = [["Ready for Approval", "Ready for Dev"], ["In Acceptance", "Done"]]
const APPROVAL = "Ready for Approval"
const READY = "Ready for Dev"
const PUSH_BACK_TO = "In Progress"

// "ok", "push-back" (needs a comment) or "no".
function moveRule(role, from, to) {
  const cols = ROLE_COLUMNS[role] || []
  if (to === READY && role !== "PO") return "no"
  if (to === APPROVAL && role !== "Designer" && role !== "PO") return "no"
  if (role === "PO" && PO_PAIRS.some((pair) => pair.includes(from) && pair.includes(to))) return "ok"
  // The PO sends a design back (Ready for Approval -> New), with a reason: /design draws it again.
  if (role === "PO" && from === APPROVAL && to === "New") return "push-back"
  // The PO sends a story back from acceptance to Ready for Dev, with a reason: the factory takes it again.
  if (role === "PO" && from === "In Acceptance" && to === READY) return "push-back"
  if (role !== "PO" && cols.includes(from) && cols.includes(to)) return "ok"
  if (role !== "Developer" && to === PUSH_BACK_TO && cols.includes(from) && STATUSES.indexOf(from) > STATUSES.indexOf(PUSH_BACK_TO)) return "push-back"
  return "no"
}

function statusOf(value) {
  return STATUSES.find((s) => s.toLowerCase() === String(value ?? "").trim().toLowerCase())
}
const MAX_JSON_BYTES = 256 * 1024
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024
const PREFIX = "window.BOARD = "

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".webm": "video/webm",
  ".mp4": "video/mp4",
}
const UPLOAD_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".webm", ".mp4", ".md", ".txt", ".json"])

// ---------------------------------------------------------------- --stop
if (args.includes("--stop")) {
  try {
    const { pid, port } = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
    process.kill(pid)
    fs.rmSync(STATE_FILE, { force: true })
    console.log(`Board server stopped (port ${port}, pid ${pid}).`)
  } catch {
    console.log("No running board server found.")
  }
  process.exit(0)
}

// ---------------------------------------------------------------- board data
function now() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

async function readBoard() {
  const text = await fsp.readFile(DATA_FILE, "utf8")
  const start = text.indexOf(PREFIX)
  if (start === -1) throw new HttpError(500, "board-data.js doesn't start with window.BOARD =")
  const json = text.slice(start + PREFIX.length).trim().replace(/;\s*$/, "")
  return JSON.parse(json)
}

async function writeBoard(board) {
  const tmp = `${DATA_FILE}.${process.pid}.tmp`
  await fsp.writeFile(tmp, PREFIX + JSON.stringify(board, null, 2) + ";\n", "utf8")
  await fsp.rename(tmp, DATA_FILE) // atomic: readers never see a half-written file
}

// One write at a time (board or timing), each on a fresh read of the file.
let queue = Promise.resolve()
function serial(job) {
  const run = queue.then(job)
  queue = run.catch(() => {})
  return run
}
function updateBoard(change) {
  return serial(async () => {
    const board = await readBoard()
    const result = change(board)
    await writeBoard(board)
    return result
  })
}

// ---------------------------------------------------------------- timing
const isoNow = () => new Date().toISOString()

// timing.json: { runs: [{ id, name, slug?, started, saved?, auto? }], files: {path: at}, items: {KEY: {...}} }
// An older file had one `run`: it becomes the first entry of `runs`.
function normalizeTiming(t) {
  const out = { runs: [], files: {}, items: {}, ...(t && typeof t === "object" ? t : {}) }
  if (!Array.isArray(out.runs)) out.runs = []
  if (out.run && typeof out.run === "object") {
    out.runs.unshift({ id: "run-" + String(out.run.started).replace(/\D/g, "").slice(0, 14), ...out.run })
  }
  delete out.run
  for (const r of out.runs) r.kind ??= "discovery"
  return out
}

async function readTiming() {
  try {
    return normalizeTiming(JSON.parse(await fsp.readFile(TIMING_FILE, "utf8")))
  } catch {
    return normalizeTiming({})
  }
}

function runId(at) {
  return "run-" + String(at || isoNow()).replace(/\D/g, "").slice(0, 14) + "-" + Math.random().toString(36).slice(2, 5)
}

// "x-clone-dms · 7 Dec 10:55"
function runName(label, at) {
  const d = new Date(at)
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  const pad = (n) => String(n).padStart(2, "0")
  return `${label} · ${d.getDate()} ${months[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`.slice(0, 60)
}

// The discovery slug an item belongs to, from its source file: docs/stories/<slug>-epic-<N>-stories.md
// or docs/epics/<slug>-epics.md, or its epic's.
function slugOf(board, item) {
  const src = String((item && item.source) || "")
  const m = src.match(/^docs\/stories\/(.+?)-(?:epic-\d+|standalone)-stories\.md/) || src.match(/^docs\/epics\/(.+?)-epics\.md/)
  if (m) return m[1]
  const parent = item && item.parent && (board.items || []).find((i) => i.key === item.parent)
  return parent && parent !== item ? slugOf(board, { source: parent.source }) : null
}

// Which run a story's build belongs to, decided once, when the PO approves it (Ready for Dev) or it
// first moves to In Progress: the open
// run for its feature (slug), else an empty run someone started, else a new run of its own. A run
// that has been saved is finished: a later story never joins it.
function assignRun(t, board, key, at) {
  const rec = itemTiming(t, key)
  if (rec.run && t.runs.some((r) => r.id === rec.run)) return
  const item = (board.items || []).find((i) => i.key === key)
  const slug = item ? slugOf(board, item) : null
  const open = t.runs.filter((r) => !r.saved)
  const used = new Set(Object.values(t.items).map((x) => x && x.run).filter(Boolean))
  let run = (slug && open.find((r) => r.slug === slug)) || open.find((r) => !r.slug && !used.has(r.id))
  if (!run) {
    run = { id: runId(at), name: runName(slug || (item && item.title) || key, at), started: at, auto: true }
    if (slug) run.slug = slug
    t.runs.push(run)
  }
  rec.run = run.id
}

async function writeTiming(timing) {
  const tmp = `${TIMING_FILE}.${process.pid}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(timing, null, 2) + "\n", "utf8")
  await fsp.rename(tmp, TIMING_FILE)
}

function updateTiming(change) {
  return serial(async () => {
    const timing = await readTiming()
    const result = await change(timing)
    if (result !== false) await writeTiming(timing)
    return timing
  })
}

const itemTiming = (timing, key) => (timing.items[key] ??= { history: [] })

// Every markdown file under the watched folders (designs one folder deep), with its mtime.
async function watchedFiles() {
  const found = []
  async function walk(rel, depth) {
    let entries = []
    try {
      entries = await fsp.readdir(path.join(ROOT, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue
      const child = rel + "/" + e.name
      if (e.isDirectory() && depth > 0) await walk(child, depth - 1)
      else if (e.isFile() && e.name.endsWith(".md")) {
        const stat = await fsp.stat(path.join(ROOT, child)).catch(() => null)
        if (stat) found.push([child, stat.mtimeMs])
      }
    }
  }
  for (const dir of WATCHED) await walk(dir, dir === "docs/designs" ? 1 : 0)
  return found
}

// Catch up with changes made straight in the files: new discovery files, tickets synced by hand,
// a status edited without the API. Moves made through the API are recorded exactly when they happen.
async function reconcile() {
  const board = await readBoard().catch(() => ({ items: [] }))
  const files = await watchedFiles()
  return updateTiming((timing) => {
    let changed = false
    const nowMs = Date.now()
    for (const [rel, mtime] of files) {
      if (timing.files[rel]) continue
      const at = new Date(Math.min(mtime, nowMs)).toISOString()
      timing.files[rel] = at
      changed = true
      // A new idea file is discovery starting for a feature. It belongs to the open run started for
      // that slug (by the hook), or to a run started a moment ago without one; failing both, the
      // clock starts with the file.
      const idea = rel.match(/^docs\/ideas\/(.+)-idea\.md$/)
      if (idea && nowMs - mtime < 10 * 60 * 1000) {
        const slug = idea[1]
        const open = timing.runs.filter((r) => !r.saved)
        const recent = (r) => nowMs - Date.parse(r.started) < 30 * 60 * 1000
        const mine = open.find((r) => r.slug === slug) ||
          open.find((r) => r.slug && recent(r) && (slug.includes(r.slug) || r.slug.includes(slug)) &&
            !open.some((o) => o !== r && o.slug === slug)) ||
          open.find((r) => !r.slug && recent(r))
        if (mine) mine.slug = slug
        else timing.runs.push({ id: runId(at), kind: "discovery", name: runName(slug, at), slug, started: at, auto: true })
      }
    }
    for (const item of board.items || []) {
      if (!item || typeof item.key !== "string") continue
      const status = statusOf(item.status) ?? "New"
      const rec = itemTiming(timing, item.key)
      const last = rec.history[rec.history.length - 1]
      if (!last || last.status !== status) {
        const at = isoNow()
        rec.history.push({ status, at, by: last ? "file" : "seen" })
        // Back to New in the file is a reset (a reset branch, a new discovery reusing the key), never a
        // send-back: the ticket's next build belongs to a new run, not the one it was in before.
        if (status === "New" && last) delete rec.run
        changed = true
      }
      if (item.design && !rec.design) {
        rec.design = isoNow()
        changed = true
      }
    }
    return changed
  })
}

function slugName(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "run"
}

// Add a late stat (the factory's seconds, turns, cost and refusals) to a run that was already
// saved, for the story it belongs to and for the run's totals.
async function patchSavedRun(id, key, stat) {
  const file = path.join(RUNS_DIR, id + ".json")
  let run
  try {
    run = JSON.parse(await fsp.readFile(file, "utf8"))
  } catch {
    return
  }
  const summary = run.summary
  if (!summary || !Array.isArray(summary.stories)) return
  const story = summary.stories.find((s) => s.key === key)
  if (!story) return
  const add = (obj, field, by) => {
    if (by === undefined) return
    obj[field] = Math.round(((obj[field] || 0) + by) * 100) / 100
  }
  for (const f of ["costUsd", "turns", "refusals"]) {
    add(story, f, stat[f])
    add(summary, f, stat[f])
  }
  try {
    await fsp.writeFile(file, JSON.stringify(run, null, 2) + "\n", "utf8")
  } catch {}
}

// A run saved before its factory posted its numbers has zeroes where the cost should be. The
// numbers are on the cards, so fill them in from there, once, only where the run has none.
async function healSavedRun(run, timing) {
  const summary = run && run.summary
  if (!summary || !Array.isArray(summary.stories) || summary.costUsd) return false
  const from = Date.parse(summary.started)
  let changed = false
  for (const story of summary.stories) {
    const stats = ((timing.items || {})[story.key] || {}).stats || []
    const mine = stats.filter((s) => !Number.isFinite(from) || Date.parse(s.at) >= from)
    for (const f of ["costUsd", "turns", "refusals"]) {
      const v = Math.round(mine.reduce((n, s) => n + (s[f] || 0), 0) * 100) / 100
      if (!story[f] && v) {
        story[f] = v
        changed = true
      }
    }
  }
  if (!changed) return false
  for (const f of ["costUsd", "turns", "refusals"]) {
    summary[f] = Math.round(summary.stories.reduce((n, s) => n + (s[f] || 0), 0) * 100) / 100
  }
  try {
    await fsp.writeFile(path.join(RUNS_DIR, run.id + ".json"), JSON.stringify(run, null, 2) + "\n", "utf8")
  } catch {}
  return true
}

async function savedRuns() {
  let names = []
  try {
    names = (await fsp.readdir(RUNS_DIR)).filter((n) => n.endsWith(".json"))
  } catch {
    return []
  }
  const runs = []
  for (const n of names) {
    try {
      runs.push(JSON.parse(await fsp.readFile(path.join(RUNS_DIR, n), "utf8")))
    } catch {}
  }
  const timing = await readTiming()
  for (const run of runs) await healSavedRun(run, timing)
  return runs.sort((a, b) => String(a.saved).localeCompare(String(b.saved)))
}

function findItem(board, key) {
  const item = Array.isArray(board.items) ? board.items.find((i) => i.key === key) : undefined
  if (!item) throw new HttpError(404, `No item ${key} on the board`)
  return item
}

// An epic's status follows its stories: all New → New, all Done → Done, all In Acceptance or Done
// → In Acceptance, anything else once work has started → In Progress.
function epicStatus(statuses) {
  const s = statuses.map((x) => STATUSES.find((k) => k.toLowerCase() === String(x ?? "").trim().toLowerCase()) ?? "New")
  if (!s.length || s.every((x) => x === "New" || x === APPROVAL || x === READY)) return "New"
  if (s.every((x) => x === "Done")) return "Done"
  if (s.every((x) => x === "In Acceptance" || x === "Done")) return "In Acceptance"
  return "In Progress"
}

function touch(item) {
  item.updated = now()
  item.updates = (Number(item.updates) || 0) + 1
}

// ---------------------------------------------------------------- validation
class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function text(value, field, max, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new HttpError(400, `${field} is required`)
    return undefined
  }
  if (typeof value !== "string") throw new HttpError(400, `${field} must be text`)
  const trimmed = value.trim()
  if (required && !trimmed) throw new HttpError(400, `${field} is required`)
  if (trimmed.length > max) throw new HttpError(400, `${field} is longer than ${max} characters`)
  return trimmed
}

// Attachments may only point at files next to the board (relative paths) or http(s) URLs.
function cleanAttachment(a) {
  if (!a || typeof a !== "object") throw new HttpError(400, "each attachment must be an object")
  const type = ["video", "image", "link"].includes(a.type) ? a.type : "link"
  const ref = text(a.path ?? a.url, "attachment path", 500, true)
  const isHttp = /^https?:\/\//i.test(ref)
  if (!isHttp && (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith("/") || ref.split(/[\\/]/).includes(".."))) {
    throw new HttpError(400, `attachment path must be relative to the repo or an http(s) URL: ${ref}`)
  }
  const out = { type, [isHttp || type === "link" ? "url" : "path"]: ref }
  const label = text(a.label, "attachment label", 200)
  if (label) out.label = label
  if (a.ac !== undefined && a.ac !== null && a.ac !== "") out.ac = typeof a.ac === "number" ? a.ac : text(String(a.ac), "ac", 20)
  if (a.result === "pass" || a.result === "fail") out.result = a.result
  return out
}

// ---------------------------------------------------------------- HTTP helpers
function send(res, status, body, type = "application/json; charset=utf-8") {
  const payload = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
  res.end(payload)
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new HttpError(413, "Body too large"))
        req.destroy()
      } else {
        chunks.push(chunk)
      }
    })
    req.on("end", () => resolve(Buffer.concat(chunks)))
    req.on("error", reject)
  })
}

async function readJson(req) {
  const raw = await readBody(req, MAX_JSON_BYTES)
  try {
    return JSON.parse(raw.toString("utf8") || "{}")
  } catch {
    throw new HttpError(400, "Body must be JSON")
  }
}

// Static files: only board.html, files under docs/ and the design kit (design/), never dotfiles,
// never outside the repo.
async function serveStatic(res, urlPath) {
  let requested
  try {
    requested = decodeURIComponent(urlPath === "/" ? "/board.html" : urlPath).replace(/^\/+/, "")
  } catch {
    throw new HttpError(400, "Bad path")
  }
  const full = path.resolve(ROOT, requested)
  // Checks run on the RESOLVED path, so "docs/../CLAUDE.md" can't sneak past them.
  const rel = path.relative(ROOT, full).split(path.sep).join("/")
  const inside = full.startsWith(ROOT + path.sep)
  const allowed = rel === "board.html" || rel.startsWith("docs/") || rel.startsWith("design/")
  const hidden = rel.split("/").some((part) => part.startsWith("."))
  if (!inside || !allowed || hidden) throw new HttpError(404, "Not found")
  const type = TYPES[path.extname(full).toLowerCase()]
  if (!type) throw new HttpError(404, "Not found")
  let stat
  try {
    stat = await fsp.stat(full)
  } catch {
    throw new HttpError(404, "Not found")
  }
  if (!stat.isFile()) throw new HttpError(404, "Not found")
  res.writeHead(200, { "Content-Type": type, "Content-Length": stat.size, "Cache-Control": "no-store" })
  fs.createReadStream(full).pipe(res)
}

// A design from /design: every path relative to the repo, under docs/designs/, no "..".
function designPath(value, field, mustExist) {
  const rel = text(value, field, 300, true).replace(/\\/g, "/")
  if (!rel.startsWith("docs/designs/") || rel.split("/").some((part) => part === ".." || part.startsWith("."))) {
    throw new HttpError(400, `${field} must be a path under docs/designs/`)
  }
  if (mustExist && !fs.existsSync(path.join(ROOT, rel))) throw new HttpError(400, `${field}: ${rel} doesn't exist`)
  return rel
}

function cleanDesign(body) {
  if (!body || typeof body !== "object" || !Array.isArray(body.screens) || body.screens.length === 0 || body.screens.length > 30) {
    throw new HttpError(400, "design needs screens: a list of 1 to 30 { title, html, images? }")
  }
  const design = {
    screens: body.screens.map((screen, i) => {
      if (!screen || typeof screen !== "object") throw new HttpError(400, `screens[${i}] must be an object`)
      const clean = {
        title: text(screen.title, `screens[${i}].title`, 120, true),
        html: designPath(screen.html, `screens[${i}].html`, true),
      }
      if (screen.images !== undefined) {
        if (!Array.isArray(screen.images) || screen.images.length > 6) throw new HttpError(400, `screens[${i}].images must be a list of at most 6`)
        clean.images = screen.images.map((img, j) => designPath(img, `screens[${i}].images[${j}]`, true))
      }
      return clean
    }),
  }
  if (body.note !== undefined) design.note = designPath(body.note, "note", true)
  return design
}

// ---------------------------------------------------------------- routes
async function handle(req, res, port) {
  const url = new URL(req.url, "http://localhost")
  const route = url.pathname

  // Same-machine only, and no cross-site writes from other pages in the browser.
  if (req.method !== "GET") {
    const origin = req.headers.origin
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) throw new HttpError(403, "Cross-origin write refused")
  }

  if (req.method === "GET" && route === "/api/health") {
    return send(res, 200, { ok: true, board: true, port, root: ROOT, version: BOARD_VERSION, pid: process.pid })
  }
  if (req.method === "GET" && route === "/api/board") return send(res, 200, await readBoard())
  if (req.method === "GET" && route === "/api/timing") {
    return send(res, 200, { now: isoNow(), version: BOARD_VERSION, timing: await reconcile(), factory: factoryState() })
  }
  if (req.method === "GET" && route === "/api/steplog") return send(res, 200, await stepLog(url.searchParams))
  if (req.method === "GET" && route === "/api/briefs") return send(res, 200, await listBriefs())
  if (req.method === "POST" && route === "/api/briefs") {
    const name = briefName(url.searchParams.get("name"))
    if (!name) throw new HttpError(400, "name must be a .md file name, e.g. polls-brief.md")
    const body = await readBody(req, 256 * 1024)
    await fsp.mkdir(BRIEFS_DIR, { recursive: true })
    await fsp.writeFile(path.join(BRIEFS_DIR, name), body)
    return send(res, 201, { name, path: "briefs/" + name })
  }
  const bm = route.match(/^\/api\/briefs\/([^/]+)\/discovery$/)
  if (bm && req.method === "POST") {
    const name = briefName(decodeURIComponent(bm[1]))
    if (!name || !fs.existsSync(path.join(BRIEFS_DIR, name))) throw new HttpError(404, "No such brief in briefs/")
    const body = await readJson(req)
    const slug = text(body.slug, "slug", 60) || slugFromBrief(name)
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new HttpError(400, "slug must be kebab-case")
    return send(res, 201, await startDiscovery(name, slug))
  }
  if (req.method === "POST" && route === "/api/sessions") {
    const body = await readJson(req)
    const id = text(body.id, "id", 80, true)
    const file = text(body.path, "path", 1000, true)
    if (!file.endsWith(".jsonl") || !path.isAbsolute(file)) throw new HttpError(400, "path must be an absolute .jsonl transcript")
    await updateTiming((t) => {
      t.sessions = Array.isArray(t.sessions) ? t.sessions : []
      if (t.sessions.some((x) => x.id === id)) return false
      t.sessions.push({ id, path: file, seen: isoNow() })
      t.sessions = t.sessions.slice(-30)
    })
    return send(res, 200, { ok: true })
  }
  if (req.method === "POST" && route === "/api/watchers") {
    const body = await readJson(req)
    const epic = text(body.epic, "epic", 40)
    watchers.set(epic || "*", Date.now())
    return send(res, 200, { ok: true })
  }
  if (req.method === "GET" && route === "/api/runs") return send(res, 200, await savedRuns())
  if (req.method === "POST" && route === "/api/run") {
    const body = await readJson(req)
    const name = text(body.name, "name", 60, true)
    const slug = text(body.slug, "slug", 60)
    if (slug && !/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new HttpError(400, "slug must be kebab-case")
    const run = { id: runId(), kind: "discovery", name, started: isoNow() }
    if (slug) run.slug = slug
    const brief = text(body.brief, "brief", 200)
    if (brief && /^briefs\/[\w.-]+\.md$/.test(brief)) run.brief = brief
    await updateTiming((t) => {
      // Starting discovery again for the same feature replaces its open run, which has nothing yet.
      if (slug) t.runs = t.runs.filter((r) => r.saved || r.slug !== slug || Object.values(t.items).some((x) => x && x.run === r.id))
      t.runs.push(run)
    })
    return send(res, 201, run)
  }
  if (req.method === "POST" && route === "/api/runs") {
    const raw = await readBody(req, 64 * 1024)
    let body
    try {
      body = JSON.parse(raw.toString("utf8") || "{}")
    } catch {
      throw new HttpError(400, "Body must be JSON")
    }
    const name = text(body.name, "name", 60, true)
    if (!body.summary || typeof body.summary !== "object") throw new HttpError(400, "summary is required")
    const timingNow = await readTiming()
    // A story's delivery (runId "story:<KEY>:<start>") is saved once, on the story's own record.
    const story = typeof body.runId === "string" && body.runId.match(/^story:([A-Za-z][A-Za-z0-9]*-\d+):(\d+)$/)
    if (story) {
      const rec = timingNow.items[story[1]] || {}
      const done = (rec.saved || {})[story[2]]
      if (body.auto === true && done) return send(res, 200, { id: done, name })
    }
    const runs = timingNow.runs
    const current = story ? null : runs.find((r) => (body.runId ? r.id === body.runId : r.started === body.summary.started))
    // An automatic save happens once per run, however many board tabs are open.
    if (body.auto === true && current && current.saved) return send(res, 200, { id: current.saved, name: current.name })
    const saved = isoNow()
    const id = slugName(name) + "-" + saved.slice(0, 16).replace(/[-:T]/g, "")
    const run = { id, name, saved, summary: body.summary }
    await fsp.mkdir(RUNS_DIR, { recursive: true })
    await fsp.writeFile(path.join(RUNS_DIR, id + ".json"), JSON.stringify(run, null, 2) + "\n", "utf8")
    if (current) {
      await updateTiming((t) => {
        const r = t.runs.find((x) => x.id === current.id)
        if (!r) return false
        r.saved = id
      })
    }
    if (story) {
      await updateTiming((t) => {
        const rec = itemTiming(t, story[1])
        rec.saved = { ...(rec.saved || {}), [story[2]]: id }
      })
    }
    return send(res, 201, run)
  }

  const d = route.match(/^\/api\/items\/([A-Za-z][A-Za-z0-9]*-\d+)\/design$/)
  if (d && req.method === "PUT") {
    const design = cleanDesign(await readJson(req))
    let approvable = false
    const saved = await updateBoard((board) => {
      const item = findItem(board, d[1])
      item.design = design
      // A story with its screens is ready for the PO: the board moves it, so nobody has to.
      if (item.type !== "Epic" && (statusOf(item.status) ?? "New") === "New") {
        item.status = APPROVAL
        delete item.factory
        approvable = true
      }
      touch(item)
      return item.design
    })
    const started = await designStartOf(d[1])
    await updateTiming((t) => {
      const rec = itemTiming(t, d[1])
      const at = isoNow()
      rec.design = at
      if (started) rec.designStart = new Date(started).toISOString()
      if (approvable) rec.history.push({ status: APPROVAL, at, by: "design", role: "Designer" })
    })
    if (approvable) await markReworked(d[1])
    return send(res, 200, saved)
  }

  if (req.method === "POST" && route === "/api/items") {
    const body = await readJson(req)
    const key = text(body.key, "key", 30)
    if (key && !/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(key)) throw new HttpError(400, "key must look like XC-12")
    const fields = {}
    const type = text(body.type, "type", 20, !key)
    if (type !== undefined) {
      if (!["Epic", "Story"].includes(type)) throw new HttpError(400, "type must be Epic or Story")
      fields.type = type
    }
    const title = text(body.title, "title", 200, !key)
    if (title !== undefined) fields.title = title
    const description = text(body.description, "description", 20000)
    if (description !== undefined) fields.description = description
    if (body.acceptanceCriteria !== undefined) {
      if (!Array.isArray(body.acceptanceCriteria) || body.acceptanceCriteria.length > 30) {
        throw new HttpError(400, "acceptanceCriteria must be a list of up to 30")
      }
      fields.acceptanceCriteria = body.acceptanceCriteria.map((c, i) => text(c, `acceptanceCriteria[${i}]`, 2000, true))
    }
    if (body.parent !== undefined) {
      const parent = body.parent === null ? null : text(body.parent, "parent", 30)
      if (parent && !/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(parent)) throw new HttpError(400, "parent must be a key or null")
      fields.parent = parent ?? null
    }
    const source = text(body.source, "source", 300)
    if (source !== undefined) fields.source = source
    if (body.dependsOn !== undefined) {
      if (!Array.isArray(body.dependsOn) || body.dependsOn.some((k) => typeof k !== "string" || !/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(k))) {
        throw new HttpError(400, "dependsOn must be a list of keys")
      }
      fields.dependsOn = [...new Set(body.dependsOn)]
    }
    const saved = await updateBoard((board) => {
      board.items = Array.isArray(board.items) ? board.items : []
      if (key) {
        const item = findItem(board, key)
        Object.assign(item, fields)
        if (fields.dependsOn && !fields.dependsOn.length) delete item.dependsOn
        touch(item)
        return item
      }
      const projectKey = (board.project && board.project.key) || "XC"
      const number = Number(board.nextNumber) || board.items.length + 1
      const stamp = now()
      const item = { key: `${projectKey}-${number}`, ...fields, status: "New", created: stamp, updated: stamp, updates: 0 }
      if (item.parent === undefined) item.parent = null
      if (item.dependsOn && !item.dependsOn.length) delete item.dependsOn
      board.items.push(item)
      board.nextNumber = number + 1
      return item
    })
    return send(res, key ? 200 : 201, saved)
  }

  const fm = route.match(/^\/api\/items\/([A-Za-z][A-Za-z0-9]*-\d+)\/factory$/)
  if (fm && req.method === "POST") {
    const body = await readJson(req)
    return send(res, 200, await finishFactory(fm[1], {
      code: Number.isFinite(body.code) ? body.code : null,
      subtype: text(body.subtype, "subtype", 40),
      result: text(body.result, "result", 20000),
      log: text(body.log, "log", 300),
    }))
  }
  const m = route.match(/^\/api\/items\/([A-Za-z][A-Za-z0-9]*-\d+)\/(comments|status|attachments|stats)$/)
  if (m && req.method === "POST") {
    const [, key, action] = m

    if (action === "comments") {
      const body = await readJson(req)
      const comment = {
        author: text(body.author, "author", 80, true),
        role: text(body.role, "role", 40),
        created: now(),
        body: text(body.body, "body", 10000, true),
      }
      if (!comment.role) delete comment.role
      if (body.attachments !== undefined) {
        if (!Array.isArray(body.attachments) || body.attachments.length > 20) throw new HttpError(400, "attachments must be a list of at most 20")
        comment.attachments = body.attachments.map(cleanAttachment)
      }
      const saved = await updateBoard((board) => {
        const item = findItem(board, key)
        item.comments = Array.isArray(item.comments) ? item.comments : []
        item.comments.push(comment)
        touch(item)
        return comment
      })
      return send(res, 201, saved)
    }

    if (action === "status") {
      const body = await readJson(req)
      const status = statusOf(body.status)
      if (!status) throw new HttpError(400, `status must be one of: ${STATUSES.join(", ")}`)
      const role = text(body.role, "role", 20)
      if (role && !ROLE_COLUMNS[role]) throw new HttpError(400, `role must be one of: ${Object.keys(ROLE_COLUMNS).join(", ")}`)
      const expected = body.from === undefined ? undefined : statusOf(body.from)
      if (body.from !== undefined && !expected) throw new HttpError(400, `from must be one of: ${STATUSES.join(", ")}`)
      const author = text(body.author, "author", 80)
      const reason = text(body.comment, "comment", 10000)
      let movedFrom = null
      const updated = await updateBoard((board) => {
        const item = findItem(board, key)
        if (item.type === "Epic") {
          throw new HttpError(400, `${key} is an epic: its status follows its stories, so move a story instead`)
        }
        const current = statusOf(item.status) ?? "New"
        movedFrom = current
        if (expected && expected !== current) {
          throw new HttpError(409, `${key} is in ${current} now, not ${expected}: someone moved it, so leave it to them`)
        }
        if (role) {
          const rule = current === status ? "ok" : moveRule(role, current, status)
          if (rule === "no") throw new HttpError(403, `A ${role} can't move ${key} from ${current} to ${status}`)
          if (rule === "push-back" && !reason) {
            throw new HttpError(400, `Pushing ${key} back to ${status} needs a comment saying why`)
          }
        } else if (status === "Done" && current !== "Done") {
          throw new HttpError(403, `Only a PO moves a ticket to Done (send "role": "PO")`)
        } else if (status === READY && current !== READY) {
          throw new HttpError(403, `Only a PO moves a story to Ready for Dev (send "role": "PO")`)
        } else if (status === APPROVAL && current !== APPROVAL) {
          throw new HttpError(403, `Only a Designer or a PO moves a story to Ready for Approval (send "role")`)
        }
        item.status = status
        if (item.factory && status !== "New") delete item.factory // moved on: the stop is dealt with
        if (status === READY) delete item.reworked // approved: what changed has been seen
        touch(item)
        if (reason) {
          item.comments = Array.isArray(item.comments) ? item.comments : []
          const comment = { author: author || role || "Unknown", role, created: now(), body: reason }
          if (!comment.role) delete comment.role
          item.comments.push(comment)
        }
        // The story's epic follows its stories (board.html applies the same rule).
        const epic = item.parent ? board.items.find((i) => i.key === item.parent && i.type === "Epic") : null
        if (epic) {
          const next = epicStatus(board.items.filter((i) => i.parent === epic.key).map((i) => i.status))
          if (epic.status !== next) {
            epic.status = next
            touch(epic)
          }
        }
        return item
      })
      const by = author || role
      const boardNow = await readBoard()
      await updateTiming((t) => {
        const rec = itemTiming(t, key)
        const last = rec.history[rec.history.length - 1]
        if (last && last.status === status) return false
        const entry = { status, at: isoNow() }
        if (by) entry.by = by
        if (role) entry.role = role
        rec.history.push(entry)
        // The build starts: the story joins its feature's run, or starts one (engineering has no
        // discovery, and a saved run is finished).
        void boardNow // a story's delivery line comes from its own history: no run to join
      })
      // The PO sent a story back with what to change (its criteria, its screens, or both), for this story
      // or the whole epic: the AI reworks it by itself and brings it back for review.
      if (role === "PO" && movedFrom === APPROVAL && status === "New") {
        startRework(key, body.scope === "epic" ? "epic" : "story", reason, author).catch((err) => console.error(`Rework: ${err.message}`))
      }
      if (movedFrom === "New" && status === APPROVAL) await markReworked(key)
      return send(res, 200, updated)
    }

    if (action === "stats") {
      const body = await readJson(req)
      const num = (v, field, max) => {
        if (v === undefined || v === null || v === "") return undefined
        const n = Number(v)
        if (!Number.isFinite(n) || n < 0 || n > max) throw new HttpError(400, `${field} must be a number from 0 to ${max}`)
        return n
      }
      const stat = { at: isoNow(), seconds: num(body.seconds, "seconds", 1e6) }
      if (stat.seconds === undefined) throw new HttpError(400, "seconds is required")
      const cost = num(body.costUsd, "costUsd", 1e4)
      const turns = num(body.turns, "turns", 1e5)
      const refusals = num(body.refusals, "refusals", 1e5)
      if (cost !== undefined) stat.costUsd = Math.round(cost * 100) / 100
      if (turns !== undefined) stat.turns = Math.round(turns)
      if (refusals !== undefined) stat.refusals = Math.round(refusals)
      const label = text(body.label, "label", 80)
      if (label) stat.label = label
      findItem(await readBoard(), key)
      const after = await updateTiming((t) => {
        const rec = itemTiming(t, key)
        ;(rec.stats ??= []).push(stat)
      })
      // The factory posts its numbers when it exits, which can be after a person has accepted the
      // story and the run was saved. Patch the saved run rather than leaving it at $0.
      const runOf = after.runs.find((r) => r.id === (after.items[key] || {}).run)
      if (runOf && runOf.saved) await patchSavedRun(runOf.saved, key, stat)
      return send(res, 201, stat)
    }

    if (action === "attachments") {
      const name = path.basename(String(url.searchParams.get("name") ?? "")).replace(/[^A-Za-z0-9._-]/g, "_")
      const ext = path.extname(name).toLowerCase()
      if (!name || name.startsWith(".") || !UPLOAD_EXTENSIONS.has(ext)) {
        throw new HttpError(400, `name must be a file name ending in one of: ${[...UPLOAD_EXTENSIONS].join(" ")}`)
      }
      findItem(await readBoard(), key) // 404 for unknown tickets before writing anything
      const data = await readBody(req, MAX_UPLOAD_BYTES)
      if (!data.length) throw new HttpError(400, "Empty file")
      const dir = path.join(QA_DIR, key)
      await fsp.mkdir(dir, { recursive: true })
      await fsp.writeFile(path.join(dir, name), data)
      return send(res, 201, { path: `docs/qa/${key}/${name}`, bytes: data.length })
    }
  }

  if (req.method === "GET") return serveStatic(res, route)
  throw new HttpError(404, "Not found")
}

// ---------------------------------------------------------------- step logs, for the assembly line
// Every event of a session transcript or a factory run, read once and then only what was appended.
const eventCache = new Map() // file → { size, events, partial, tasks }
const LOGS_DIR = path.join(ROOT, "docs", "tracker", "factory-logs")
const one = (v, n = 140) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n)
function describeTool(name, input = {}) {
  if (name === "Bash") return "$ " + one(input.command, 160)
  if (["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"].includes(name)) return name + " " + path.relative(ROOT, String(input.file_path || input.notebook_path || "")) 
  if (name === "Grep" || name === "Glob") return name + " " + one(input.pattern, 80) + (input.path ? " in " + path.relative(ROOT, String(input.path)) : "")
  if (name === "Skill") return "/" + (input.skill || input.command || "") + " " + one(input.args, 80)
  if (name === "Agent" || name === "Task") return "agent " + (input.subagent_type || "") + ": " + one(input.description, 90)
  if (name === "TodoWrite" || name === "TaskCreate" || name === "TaskUpdate") return "task list"
  if (name.startsWith("mcp__board__")) {
    const tool = name.replace("mcp__board__", "")
    if (tool === "move_ticket") return "board: " + input.key + " → " + input.status
    if (tool === "add_comment") return "board: comment on " + input.key + ": " + one(input.body, 80)
    return "board: " + tool + " " + (input.key || "")
  }
  return name + " " + one(JSON.stringify(input), 90)
}
// One transcript or stream line → zero or more events { at, agent, kind, tool, text, id, input }.
function toEvents(at, msg, agent) {
  const out = []
  const content = msg && msg.message && msg.message.content
  if (!Array.isArray(content)) return out
  for (const b of content) {
    if (msg.type === "assistant" && b.type === "text" && b.text && b.text.trim()) out.push({ at, agent, kind: "text", text: one(b.text, 600) })
    if (msg.type === "assistant" && b.type === "tool_use") {
      const ev = { at, agent, kind: "tool", tool: b.name, text: describeTool(b.name, b.input || {}), id: b.id }
      if (/^(TodoWrite|TaskCreate|TaskUpdate|Agent|Task|Edit|Write|MultiEdit)$/.test(b.name)) ev.input = b.input
      out.push(ev)
    }
    if (msg.type === "user" && b.type === "tool_result") {
      const text = Array.isArray(b.content) ? b.content.map((c) => c.text || "").join("\n") : String(b.content ?? "")
      // Playwright's list reporter: "✓  3 [verify] › e2e/xc-31.spec.ts:20:3 › AC2: …" / "✘ …"
      const tests = []
      for (const line of text.split("\n")) {
        const m = line.match(/([✓✘×])\s+\d+\s.*?›\s*(AC(\d+)[^(]*)/)
        if (m) tests.push({ ac: m[3], pass: m[1] === "✓", text: one(m[2], 120) })
      }
      out.push({ at, agent, kind: "result", id: b.tool_use_id, error: !!b.is_error, text: one(text, 300), tests })
    }
  }
  return out
}
async function eventsOf(file, factory) {
  let st
  try {
    st = await fsp.stat(file)
  } catch {
    return []
  }
  let c = eventCache.get(file)
  if (!c || st.size < c.size) c = { size: 0, events: [], partial: "" }
  if (st.size > c.size) {
    const fh = await fsp.open(file, "r")
    const buf = Buffer.alloc(st.size - c.size)
    await fh.read(buf, 0, buf.length, c.size)
    await fh.close()
    const lines = (c.partial + buf.toString("utf8")).split("\n")
    c.partial = lines.pop()
    const sub = /[\\/]subagents[\\/]/.test(file)
    for (const line of lines) {
      let row
      try {
        row = JSON.parse(line)
      } catch {
        continue
      }
      if (factory) {
        const at = Date.parse(row.at)
        c.events.push(...toEvents(at, row.ev, row.ev && row.ev.parent_tool_use_id ? "sub" : null))
      } else {
        const at = Date.parse(row.timestamp)
        if (!Number.isFinite(at)) continue
        c.events.push(...toEvents(at, row, sub || row.isSidechain ? "sub" : null))
      }
    }
    c.size = st.size
    eventCache.set(file, c)
  }
  return c.events
}
async function sessionFiles(timing) {
  const files = []
  for (const s of timing.sessions || []) {
    files.push(s.path)
    // Newer Claude Code keeps each subagent's transcript next to the session's.
    try {
      const dir = s.path.replace(/\.jsonl$/, "") + "/subagents"
      for (const f of await fsp.readdir(dir)) if (f.endsWith(".jsonl")) files.push(path.join(dir, f))
    } catch {}
  }
  return files
}
// A discovery file's outline: its headings and the requirement IDs it defines.
async function outlineOf(rel) {
  if (!rel || rel.includes("..") || !/^docs\/[\w./-]+\.md$/.test(rel)) return null
  let text
  try {
    text = await fsp.readFile(path.join(ROOT, rel), "utf8")
  } catch {
    return null
  }
  const headings = [...text.matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => one(m[1], 80)).slice(0, 40)
  const ids = {}
  for (const m of text.matchAll(/\b(NF|R|N)(\d+)\b/g)) (ids[m[1]] ??= new Set()).add(Number(m[2]))
  const range = (set) => (set ? [...set].sort((a, b) => a - b) : [])
  const keys = [...new Set([...text.matchAll(/\bXC-\d+\b/g)].map((m) => m[0]))]
  return { file: rel, headings, R: range(ids.R), N: range(ids.N), NF: range(ids.NF), keys, criteria: (text.match(/^\s*-\s*\[?\s*\]?\s*AC\d+|^\s*\d+\.\s/gm) || []).length }
}
async function stepLog(q) {
  const from = Number(q.get("from")) || 0
  const to = Number(q.get("to")) || Date.now()
  const source = q.get("source")
  const key = q.get("key")
  let all = []
  if (source === "factory" && key && /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(key)) {
    let names = []
    try {
      names = (await fsp.readdir(LOGS_DIR)).filter((f) => f.startsWith(key + "-") && f.endsWith(".events.jsonl"))
    } catch {}
    for (const f of names.sort()) all.push(...(await eventsOf(path.join(LOGS_DIR, f), true)))
  } else if (source === "session") {
    for (const f of await sessionFiles(await readTiming())) all.push(...(await eventsOf(f, false)))
    // Discovery the board started runs through factory.mjs: its events count as the session's.
    try {
      for (const f of await fsp.readdir(LOGS_DIR)) {
        if (f.endsWith(".events.jsonl") && !/^[A-Za-z][A-Za-z0-9]*-\d+-/.test(f)) all.push(...(await eventsOf(path.join(LOGS_DIR, f), true)))
      }
    } catch {}
  }
  const events = all.filter((e) => e.at >= from && e.at <= to).sort((a, b) => a.at - b.at)
  // The step's own to-do list: the last TodoWrite, or the TaskCreate/TaskUpdate calls.
  let todos = []
  const tasks = new Map()
  const agents = []
  const files = new Set()
  const tests = {}
  const byId = new Map()
  for (const e of events) {
    if (e.kind === "tool") {
      byId.set(e.id, e)
      if (e.tool === "TodoWrite" && e.input && Array.isArray(e.input.todos)) {
        todos = e.input.todos.map((t) => ({ text: one(t.content || t.activeForm, 90), status: t.status }))
      } else if (e.tool === "TaskCreate" && e.input) {
        tasks.set(String(tasks.size + 1), { text: one(e.input.subject || e.input.description, 90), status: "pending" })
      } else if (e.tool === "TaskUpdate" && e.input && tasks.has(String(e.input.taskId))) {
        const t = tasks.get(String(e.input.taskId))
        if (e.input.status) t.status = e.input.status
        if (e.input.subject) t.text = one(e.input.subject, 90)
      } else if ((e.tool === "Agent" || e.tool === "Task") && e.input) {
        agents.push({ id: e.id, type: e.input.subagent_type || "agent", text: one(e.input.description, 90), at: e.at, end: null })
      } else if (/^(Edit|Write|MultiEdit)$/.test(e.tool) && e.input && e.input.file_path) {
        files.add(path.relative(ROOT, String(e.input.file_path)))
      }
    }
    if (e.kind === "result") {
      const a = agents.find((x) => x.id === e.id)
      if (a) a.end = e.at
      for (const t of e.tests || []) tests[t.ac] = { pass: t.pass, at: e.at, text: t.text }
      const call = byId.get(e.id)
      if (call && call.tool === "TaskCreate") {
        const m = e.text.match(/#(\d+)/)
        if (m && !tasks.has(m[1])) {
          const last = [...tasks.entries()].pop()
          if (last) {
            tasks.delete(last[0])
            tasks.set(m[1], last[1])
          }
        }
      }
    }
  }
  if (!todos.length) todos = [...tasks.values()]
  const shown = events
    .filter((e) => e.kind !== "result" || e.error || (e.tests && e.tests.length))
    .filter((e) => !(e.kind === "tool" && /^(TodoWrite|TaskCreate|TaskUpdate)$/.test(e.tool)))
    .slice(-Number(q.get("limit") || 400))
    .map(({ input, ...e }) => e)
  const last = [...events].reverse().find((e) => e.kind === "tool" || e.kind === "text")
  return {
    from, to, count: events.length, events: shown, todos, agents, files: [...files], tests,
    last: last ? { at: last.at, kind: last.kind, text: last.text } : null,
    outline: await outlineOf(q.get("file")),
  }
}

// When /design started on a story: its last Skill call for that key in the sessions and the factory
// logs (within the last three hours). The design step on a story's line runs from there.
async function designStartOf(key) {
  const since = Date.now() - 3 * 3600 * 1000
  const files = await sessionFiles(await readTiming())
  try {
    for (const f of await fsp.readdir(LOGS_DIR)) if (f.endsWith(".events.jsonl")) files.push(path.join(LOGS_DIR, f))
  } catch {}
  let best = 0
  const re = new RegExp("(^|[^\\w-])" + key.replace(/[-]/g, "\\-") + "(?!\\d)")
  for (const f of files) {
    for (const e of await eventsOf(f, f.startsWith(LOGS_DIR))) {
      if (e.kind === "tool" && e.tool === "Skill" && /^\/design\b/.test(e.text) && re.test(e.text) && e.at >= since && e.at > best) best = e.at
    }
  }
  return best || null
}

// ---------------------------------------------------------------- briefs: drop one on the board, start discovery
const BRIEFS_DIR = path.join(ROOT, "briefs")
const briefName = (v) => {
  const n = path.basename(String(v || ""))
  return /^[\w][\w.-]{0,80}\.md$/.test(n) ? n : null
}
const slugFromBrief = (n) => "x-clone-" + n.replace(/(-brief)?\.md$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^x-clone-/, "")
async function listBriefs() {
  let names = []
  try {
    names = (await fsp.readdir(BRIEFS_DIR)).filter((n) => briefName(n))
  } catch {}
  const t = await readTiming()
  const out = []
  for (const n of names.sort()) {
    const st = await fsp.stat(path.join(BRIEFS_DIR, n)).catch(() => null)
    const runs = t.runs.filter((r) => r.brief === "briefs/" + n)
    const run = runs[runs.length - 1] || null
    out.push({ name: n, path: "briefs/" + n, size: st ? st.size : 0, mtime: st ? new Date(st.mtimeMs).toISOString() : null,
      slug: run ? run.slug : slugFromBrief(n), run: run ? { id: run.id, started: run.started, pid: run.pid || null, alive: !!(run.pid && alive(run.pid)), exit: run.exit || null } : null })
  }
  return out
}
// Discovery for a brief, unattended, through factory.mjs with the discovery allowlist. The board
// starts the run clock itself, so nothing depends on how the prompt was typed.
async function startDiscovery(name, slug) {
  if (!fs.existsSync(FACTORY)) throw new HttpError(409, "This repo has no factory.mjs: run /discovery in Claude instead")
  const settings = path.join(ROOT, ".claude", "discovery-settings.json")
  if (!fs.existsSync(settings) && !fs.existsSync(FACTORY_SETTINGS)) throw new HttpError(409, "No .claude/discovery-settings.json in this repo")
  const t0 = await readTiming()
  const busy = t0.runs.find((r) => r.brief === "briefs/" + name && r.pid && alive(r.pid))
  if (busy) throw new HttpError(409, `Discovery for ${name} is already running`)
  const at = isoNow()
  const run = { id: runId(at), kind: "discovery", name: runName(slug, at), slug, brief: "briefs/" + name, started: at, by: "board" }
  await fsp.mkdir(LOGS_DIR, { recursive: true })
  const log = path.join(LOGS_DIR, `discovery-${slug}-${at.slice(0, 16).replace(/[-:]/g, "").replace("T", "-")}.log`)
  const fd = fs.openSync(log, "a")
  const child = spawn(process.execPath, [FACTORY, `/discovery briefs/${name} ${slug}`], {
    cwd: ROOT, detached: true, stdio: ["ignore", fd, fd], env: { ...process.env, BOARD_RUN: run.id },
  })
  fs.closeSync(fd)
  child.unref()
  run.pid = child.pid
  run.log = path.relative(ROOT, log)
  await updateTiming((t) => {
    // Starting discovery again for the same feature replaces an open run that has nothing yet.
    t.runs = t.runs.filter((r) => r.saved || r.slug !== slug || Object.values(t.items).some((x) => x && x.run === r.id) || r.pid)
    t.runs.push(run)
  })
  console.log(`Discovery: ${name} → ${slug} started (pid ${child.pid}, log ${run.log}).`)
  tail(log, slug)
  child.on("exit", (code) => {
    console.log(`Discovery: ${slug} finished (exit ${code}).`)
    updateTiming((t) => {
      const r = t.runs.find((x) => x.id === run.id)
      if (r) r.exit = { code, at: isoNow() }
    }).catch(() => {})
  })
  return run
}

// A story sent back from Ready for Approval with what to change: /rework, unattended, on the discovery
// allowlist. It reads the PO's comment, changes the story's criteria, its screens or both, and brings it
// back to Ready for Approval. Scope "epic": every story of the epic still waiting for approval goes back
// with it, and they're reworked together, so the screens stay one design.
const reworks = new Map() // target key (story or epic) → { child, keys }
const reworkingKeys = () => [...reworks.values()].flatMap((r) => r.keys)
async function startRework(key, scope, comment, author) {
  if (!fs.existsSync(FACTORY)) return
  const board = await readBoard()
  const story = board.items.find((i) => i.key === key)
  if (!story) return
  const epic = scope === "epic" && story.parent ? board.items.find((i) => i.key === story.parent && i.type === "Epic") : null
  let keys = [key]
  if (epic) {
    const others = board.items.filter((i) => i.parent === epic.key && i.key !== key && statusOf(i.status) === APPROVAL)
    keys = [key, ...others.map((i) => i.key)]
    await updateBoard((b) => {
      for (const k of others.map((i) => i.key)) {
        const it = findItem(b, k)
        it.status = "New"
        it.comments = Array.isArray(it.comments) ? it.comments : []
        it.comments.push({ author: author || "PO", role: "PO", created: now(), body: `Sent back with the whole epic (${epic.key}), from ${key}: ${comment}` })
        touch(it)
      }
      const ep = findItem(b, epic.key)
      ep.comments = Array.isArray(ep.comments) ? ep.comments : []
      ep.comments.push({ author: author || "PO", role: "PO", created: now(), body: `The whole epic sent back for rework: ${comment}` })
      touch(ep)
    })
  }
  const target = epic ? epic.key : key
  if (reworks.has(target)) return
  // What each story looked like when it went back, so its return can say what changed.
  const at = isoNow()
  const snap = (k) => {
    const it = board.items.find((i) => i.key === k) || {}
    const screens = (it.design && Array.isArray(it.design.screens) ? it.design.screens : []).map((sc) => sc.html)
    return { ac: Array.isArray(it.acceptanceCriteria) ? it.acceptanceCriteria : [], description: it.description || "", title: it.title || "", screens }
  }
  await updateTiming((t) => {
    for (const k of keys) {
      const rec = itemTiming(t, k)
      if (k !== key) rec.history.push({ status: "New", at, by: author || "PO", role: "PO" })
      rec.rework = { at, scope, target, comment, before: snap(k) }
    }
  })
  await fsp.mkdir(LOGS_DIR, { recursive: true })
  const log = path.join(LOGS_DIR, `rework-${target}-${at.slice(0, 16).replace(/[-:]/g, "").replace("T", "-")}.log`)
  const fd = fs.openSync(log, "a")
  const child = spawn(process.execPath, [FACTORY, `/rework ${target}`], {
    cwd: ROOT, detached: true, stdio: ["ignore", fd, fd], env: { ...process.env, BOARD_RUN: "rework" },
  })
  fs.closeSync(fd)
  child.unref()
  reworks.set(target, { child, keys })
  await updateTiming((t) => { for (const k of keys) itemTiming(t, k).rework.log = path.relative(ROOT, log) })
  console.log(`Rework: ${keys.join(", ")} sent back (${scope}), being reworked now (pid ${child.pid}, log ${path.relative(ROOT, log)}).`)
  tail(log, target)
  child.on("exit", async (code) => {
    reworks.delete(target)
    console.log(`Rework: ${target} finished (exit ${code}).`)
    // A story still in New: the rework didn't bring it back. Say so on the card, never leave it looking busy.
    const b = await readBoard().catch(() => null)
    const left = b ? keys.filter((k) => (statusOf((b.items.find((i) => i.key === k) || {}).status) ?? "New") === "New") : []
    if (left.length) {
      await updateBoard((bb) => {
        for (const k of left) {
          const it = findItem(bb, k)
          it.comments = Array.isArray(it.comments) ? it.comments : []
          it.comments.push({ author: "rework", role: "Designer", created: now(), body: `The rework ended without bringing ${k} back to Ready for Approval (exit ${code}). Log: ${path.relative(ROOT, log)}. Run /rework ${target} in Claude, or send it back again.` })
          touch(it)
        }
      }).catch(() => {})
      await updateTiming((t) => { for (const k of left) { const r = itemTiming(t, k).rework; if (r) r.failed = isoNow() } }).catch(() => {})
    }
  })
}

// A reworked story is back in Ready for Approval: write on its card what changed, from what it was.
async function markReworked(key) {
  const t = await readTiming()
  const rw = (t.items[key] || {}).rework
  if (!rw || rw.back) return
  const board = await readBoard()
  const it = board.items.find((i) => i.key === key)
  if (!it) return
  const before = rw.before || {}
  const parts = []
  const was = before.ac || [], now_ = Array.isArray(it.acceptanceCriteria) ? it.acceptanceCriteria : []
  for (let i = 0; i < Math.max(was.length, now_.length); i++) {
    if (i >= was.length) parts.push(`AC${i + 1} added`)
    else if (i >= now_.length) parts.push(`AC${i + 1} removed`)
    else if (String(was[i]).trim() !== String(now_[i]).trim()) parts.push(`AC${i + 1} rewritten`)
  }
  if ((before.title || "") !== (it.title || "")) parts.push("title changed")
  if ((before.description || "").trim() !== (it.description || "").trim()) parts.push("description changed")
  const screens = it.design && Array.isArray(it.design.screens) ? it.design.screens.map((sc) => sc.html) : []
  const since = Date.parse(rw.at)
  let redrawn = 0, added = 0
  for (const h of screens) {
    if (!(before.screens || []).includes(h)) { added++; continue }
    try { if (fs.statSync(path.join(ROOT, h)).mtimeMs > since) redrawn++ } catch {}
  }
  if (redrawn) parts.push(`${redrawn} screen${redrawn > 1 ? "s" : ""} redrawn`)
  if (added) parts.push(`${added} screen${added > 1 ? "s" : ""} added`)
  const summary = parts.length ? parts.join(" · ") : "nothing changed: read the rework's comment"
  await updateBoard((b) => {
    const x = findItem(b, key)
    x.reworked = { at: now(), summary }
    touch(x)
  })
  await updateTiming((tt) => { const r = itemTiming(tt, key).rework; if (r) r.back = isoNow() })
}

// ---------------------------------------------------------------- the factory, started by the board
const FACTORY = path.join(ROOT, "factory.mjs")
const FACTORY_SETTINGS = path.join(ROOT, ".claude", "factory-settings.json")
const FACTORY_LOCK = path.join(ROOT, "docs", "tracker", "factory.json")
const FACTORY_LOGS = path.join(ROOT, "docs", "tracker", "factory-logs")
const WATCHER_TTL = 20000
const watchers = new Map() // epic key, or "*" for every epic → when it last reported in
const keyNum = (k) => Number(String(k).split("-").pop()) || 0
function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === "EPERM"
  }
}
// Several builds at once, one per epic: the first in this checkout, the others each in a git worktree
// of their own next to it (../<repo>-<epic>), with their own dev server, made by the board. Stories of
// one epic share code, so they never build at the same time. BOARD_FACTORY_SLOTS sets how many (2).
const SLOTS = Math.max(1, Number(process.env.BOARD_FACTORY_SLOTS) || 2)
const WORKTREES = path.join(ROOT, "docs", "tracker", "worktrees.json")
function readRuns() {
  try {
    const lock = JSON.parse(fs.readFileSync(FACTORY_LOCK, "utf8"))
    return Array.isArray(lock.runs) ? lock.runs : lock && lock.pid ? [lock] : [] // the old one-run lock
  } catch {
    return []
  }
}
function writeRuns(runs) {
  if (runs.length) fs.writeFileSync(FACTORY_LOCK, JSON.stringify({ runs }, null, 2) + "\n")
  else fs.rmSync(FACTORY_LOCK, { force: true })
}
function dropRun(key) {
  writeRuns(readRuns().filter((r) => r.key !== key))
}
// The runs still going. One that died while nobody watched (a board restart, a crash) is finished now, once.
function runningFactories() {
  const runs = readRuns()
  const live = []
  for (const r of runs) {
    if (r.pid && alive(r.pid)) {
      try {
        r.quietMs = Date.now() - fs.statSync(path.join(ROOT, r.log)).mtimeMs
      } catch {}
      live.push(r)
    } else if (r.key) {
      finishFactory(r.key, { code: null, lost: true, log: r.log, started: r.started }).catch(() => {})
      if (r.devPid) stopDev(r.devPid)
    }
  }
  if (live.length !== runs.length) writeRuns(live)
  return live
}
function runningFactory() {
  return runningFactories()[0] || null
}

// How a factory run ended. Anything but a story that moved on (In Review or later, or moved by a
// person) is a stop: back to New with the reason on the card, never a silent In Progress.
const reported = new Map() // key → when its run last reported
async function finishFactory(key, { code = null, subtype = "", result = "", log = "", lost = false, started = "" } = {}) {
  if (lost && reported.has(key) && (!started || reported.get(key) >= Date.parse(started))) return { stopped: false }
  reported.set(key, Date.now())
  const board = await readBoard()
  const item = board.items.find((i) => i.key === key)
  if (!item || statusOf(item.status) !== "In Progress") return { stopped: false, status: item ? item.status : null }
  if (!log) {
    try {
      const names = (await fsp.readdir(LOGS_DIR)).filter((f) => f.startsWith(key + "-") && f.endsWith(".log")).sort()
      if (names.length) log = path.relative(ROOT, path.join(LOGS_DIR, names[names.length - 1]))
    } catch {}
  }
  const why = result ? result.trim()
    : lost ? "The factory process ended without reporting (the board was restarted, or it crashed)."
    : `The factory exited${code !== null ? " with code " + code : ""} without moving the story on.`
  // The reason on the card: the first few meaningful lines, so it names the actual failure.
  const first = why.split("\n").map((l) => l.replace(/^[#>*\s-]+/, "").replace(/\*\*/g, "").trim()).filter((l) => l.length > 3).slice(0, 3).join(" ") || why
  const body = `Factory stopped: the run ended with ${key} still In Progress, so it's back in New.\n\n${why.slice(0, 3000)}` +
    (log ? `\n\nLog: ${log}` : "") + `\n\nFix what it says, then drag ${key} to Ready for Dev to run it again.`
  await updateBoard((b) => {
    const it = findItem(b, key)
    if (statusOf(it.status) !== "In Progress") return
    it.status = "New"
    it.factory = { state: "stopped", at: now(), reason: one(first, 240), log, code, subtype: subtype || null }
    it.comments = Array.isArray(it.comments) ? it.comments : []
    it.comments.push({ author: "factory", role: "Developer", created: now(), body })
    touch(it)
    const epic = it.parent ? b.items.find((i) => i.key === it.parent && i.type === "Epic") : null
    if (epic) epic.status = epicStatus(b.items.filter((i) => i.parent === epic.key).map((i) => i.status))
  })
  await updateTiming((t) => {
    itemTiming(t, key).history.push({ status: "New", at: isoNow(), by: "factory", role: "Developer", stopped: true })
  })
  console.log(`Factory: ${key} stopped and is back in New: ${one(first, 120)}`)
  return { stopped: true }
}
// null when this repo has no factory (engineering, product): the board then shows nothing about it.
function factoryState() {
  if (!fs.existsSync(FACTORY)) return null
  const off = process.env.BOARD_FACTORY === "off" ? "turned off (BOARD_FACTORY=off)"
    : !fs.existsSync(FACTORY_SETTINGS) ? "no .claude/factory-settings.json yet (Step 17 creates it)" : null
  const live = [...watchers].filter(([, at]) => Date.now() - at < WATCHER_TTL).map(([epic]) => epic)
  const runs = runningFactories()
  return { auto: !off, off, running: runs[0] || null, runs, slots: SLOTS, watchers: live, reworking: reworkingKeys(), discovering: discoveringSlugs }
}

// The features whose discovery the board is running right now (their New stories are being written and designed).
let discoveringSlugs = []
setInterval(async () => {
  try {
    const t = await readTiming()
    discoveringSlugs = t.runs.filter((r) => r.pid && !r.exit && alive(r.pid)).map((r) => r.slug).filter(Boolean)
  } catch {}
}, 3000).unref()

// Print a running factory's log in this terminal, line by line, as it grows.
const tailing = new Set()
// Several at once (a build and a discovery): one watcher per file, each line prefixed with its run.
function tail(file, key) {
  if (tailing.has(file)) return
  let pos = 0
  try {
    pos = fs.statSync(file).size
  } catch {}
  let rest = ""
  tailing.add(file)
  fs.watchFile(file, { interval: 700 }, (cur) => {
    if (cur.size <= pos) return
    const fd = fs.openSync(file, "r")
    const buf = Buffer.alloc(cur.size - pos)
    fs.readSync(fd, buf, 0, buf.length, pos)
    fs.closeSync(fd)
    pos = cur.size
    const lines = (rest + buf.toString("utf8")).split("\n")
    rest = lines.pop()
    for (const line of lines) if (line.trim()) console.log(`  [${key}] ${line}`)
  })
}

// ---------------------------------------------------------------- worktrees for a second build
const repoName = path.basename(ROOT)
function readWorktrees() {
  try {
    return JSON.parse(fs.readFileSync(WORKTREES, "utf8"))
  } catch {
    return {}
  }
}
// Run a command, its output into the story's log; resolves with its exit code and output.
function run(cmd, args, { cwd, log, input, env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"], shell: process.platform === "win32" })
    let out = ""
    const write = (d) => {
      out += d
      if (log) fs.appendFileSync(log, d)
    }
    child.stdout.on("data", write)
    child.stderr.on("data", write)
    child.on("error", (err) => resolve({ code: -1, out: out + err.message }))
    child.on("close", (code) => resolve({ code, out }))
    if (input !== undefined) child.stdin.end(input)
    else child.stdin.end()
  })
}
const note = (log, line) => fs.appendFileSync(log, `[board] ${line}\n`)
async function must(what, p) {
  const r = await p
  if (r.code !== 0) throw new Error(`${what} failed (exit ${r.code}): ${one(r.out.split("\n").filter(Boolean).slice(-3).join(" "), 300)}`)
  return r
}
function copyIfThere(from, to) {
  if (!fs.existsSync(from)) return false
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.cpSync(from, to, { recursive: true, force: true })
  return true
}
// The epic's checkout next to this one: made from this one as it is now, committed or not.
async function worktreeFor(epic, log) {
  const name = `${repoName}-${epic.toLowerCase()}`
  const dir = path.join(path.dirname(ROOT), name)
  const branch = `factory/${epic.toLowerCase()}`
  const known = readWorktrees()
  if (!fs.existsSync(path.join(dir, ".git"))) {
    note(log, `Making a worktree for ${epic}: ${dir} on branch ${branch}`)
    const exists = (await run("git", ["rev-parse", "--verify", "--quiet", branch], { cwd: ROOT })).code === 0
    await must("git worktree add", run("git", exists ? ["worktree", "add", dir, branch] : ["worktree", "add", "-b", branch, dir], { cwd: ROOT, log }))
    // This checkout's changes that aren't committed yet (the stories, their designs, your edits to the
    // CLAUDE.md files and skills) go with it; the app's code and tests don't: they come from the last
    // commit, so a build running here meanwhile never leaks half-written code into the other branch.
    const notCode = ["--", ".", ":(exclude)src/frontend/src", ":(exclude)src/frontend/e2e", ":(exclude)docs/tracker", ":(exclude)docs/qa"]
    const diff = await run("git", ["diff", "HEAD", "--binary", ...notCode], { cwd: ROOT })
    if (diff.out.trim()) await must("applying the uncommitted changes", run("git", ["apply", "--whitespace=nowarn"], { cwd: dir, input: diff.out, log }))
    const others = (await run("git", ["ls-files", "--others", "--exclude-standard", "-z", ...notCode], { cwd: ROOT })).out.split("\0").filter(Boolean)
    for (const f of others) copyIfThere(path.join(ROOT, f), path.join(dir, f))
    note(log, `Copied ${others.length} new file(s) and the uncommitted changes.`)
    known[epic] = { dir, branch, created: isoNow() }
    fs.writeFileSync(WORKTREES, JSON.stringify(known, null, 2) + "\n")
  }
  // Every time: the latest stories and designs (a rework may have changed them), the board's data, the
  // factory's allowlist, the saved sign-in for the tests (copied, never read) and where the board is.
  for (const d of ["ideas", "prds", "epics", "stories", "designs"]) copyIfThere(path.join(ROOT, "docs", d), path.join(dir, "docs", d))
  for (const f of ["docs/tracker/board-data.js", ".claude/factory-settings.json", ".claude/settings.local.json",
    "src/frontend/e2e/.auth/user.json", "src/frontend/.env"]) copyIfThere(path.join(ROOT, f), path.join(dir, f))
  fs.writeFileSync(path.join(dir, ".board-server.json"), JSON.stringify({ port: boardPort }) + "\n")
  if (!fs.existsSync(path.join(dir, "src", "frontend", "node_modules"))) {
    note(log, "Installing the app's packages in the worktree (pnpm install, a minute or two the first time)…")
    await must("pnpm install", run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], { cwd: path.join(dir, "src", "frontend"), log }))
  }
  return dir
}
async function portFree(port) {
  try {
    await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(700) })
    return false
  } catch (err) {
    return !String(err && (err.cause?.code || err.message)).match(/timeout|abort/i) // refused: free
  }
}
async function startDev(dir, used, log) {
  let port = 5174
  while (used.includes(port) || !(await portFree(port))) port++
  note(log, `Starting the worktree's dev server on :${port}…`)
  const fd = fs.openSync(log, "a")
  const child = spawn("pnpm", ["dev", "--port", String(port), "--strictPort"], {
    cwd: path.join(dir, "src", "frontend"), detached: true, stdio: ["ignore", fd, fd], shell: process.platform === "win32",
    env: { ...process.env, APP_PORT: String(port) },
  })
  fs.closeSync(fd)
  child.unref()
  for (let i = 0; i < 90; i++) {
    await sleep(1000)
    if (!alive(child.pid)) throw new Error(`the dev server on :${port} exited at start: see the log`)
    try {
      const r = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(1500) })
      if (r.status < 500) return { port, pid: child.pid }
    } catch {}
  }
  stopDev(child.pid)
  throw new Error(`the dev server on :${port} didn't answer within 90 s`)
}
function stopDev(pid) {
  try {
    process.kill(-pid, "SIGTERM") // its whole group: pnpm, vite
  } catch {
    try {
      process.kill(pid, "SIGTERM")
    } catch {}
  }
}

let dispatching = false
async function dispatch(port) {
  if (dispatching) return
  dispatching = true
  try {
    const state = factoryState()
    if (!state || !state.auto || state.watchers.includes("*")) return
    const runs = state.runs
    if (runs.length >= SLOTS) return
    const board = await readBoard()
    const byKey = new Map(board.items.map((i) => [i.key, i]))
    // An epic already building waits for its story to finish: stories of one epic share code.
    const busy = new Set(runs.map((r) => r.epic).filter(Boolean))
    const next = board.items
      .filter((i) => i.type !== "Epic" && statusOf(i.status) === READY && !state.watchers.includes(i.parent) && !(i.parent && busy.has(i.parent)))
      .sort((a, b) => keyNum(a.key) - keyNum(b.key))
      .find((s) => (s.dependsOn || []).every((d) => statusOf(byKey.get(d)?.status) === "Done"))
    if (!next) return
    // Where: an epic that has its worktree builds there; otherwise this checkout, if it's free; otherwise
    // a new worktree for the epic.
    const epic = next.parent || next.key
    const here = !readWorktrees()[epic] && !runs.some((r) => !r.dir)
    // Claim it through the API, like any other move: the same rules, history and timing.
    const res = await fetch(`http://127.0.0.1:${port}/api/items/${next.key}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "In Progress", role: "Developer", from: READY, author: "factory" }),
    })
    if (!res.ok) return
    await fsp.mkdir(FACTORY_LOGS, { recursive: true })
    const stamp = isoNow().slice(0, 16).replace(/[-:]/g, "").replace("T", "-")
    const log = path.join(FACTORY_LOGS, `${next.key}-${stamp}.log`)
    fs.appendFileSync(log, "")
    tail(log, next.key)
    const entry = { pid: process.pid, key: next.key, epic, started: isoNow(), log: path.relative(ROOT, log), preparing: !here }
    writeRuns([...readRuns().filter((r) => r.key !== next.key), entry])
    launch(next.key, epic, here, log, entry, runs.map((r) => r.appPort).filter(Boolean)).catch(async (err) => {
      console.error(`Factory: ${next.key} couldn't start: ${err.message}`)
      note(log, `Couldn't start: ${err.message}`)
      dropRun(next.key)
      await finishFactory(next.key, { result: `The board couldn't start the build: ${err.message}`, log: entry.log }).catch(() => {})
    })
  } catch (err) {
    console.error(`Factory: couldn't start (${err.message}).`)
  } finally {
    dispatching = false
  }
}

async function launch(key, epic, here, log, entry, usedPorts) {
  let dir = ROOT
  let dev = null
  if (!here) {
    console.log(`Factory: ${key} builds in its epic's worktree (${epic}: ${readWorktrees()[epic] ? "reusing it" : "this checkout is busy, so making one"}).`)
    dir = await worktreeFor(epic, log)
    dev = await startDev(dir, usedPorts, log)
  }
  const fd = fs.openSync(log, "a")
  // Detached: restarting the board (a newer version, Ctrl+C) never kills a build half-way.
  const child = spawn(process.execPath, [path.join(dir, "factory.mjs"), key], {
    cwd: dir, detached: true, stdio: ["ignore", fd, fd],
    // The worktree's run writes its step log here, so the board shows it like any other.
    env: { ...process.env, BOARD_PORT: String(boardPort), FACTORY_LOGS_DIR: FACTORY_LOGS, BOARD_ROOT: ROOT, ...(dev ? { APP_PORT: String(dev.port) } : {}) },
  })
  fs.closeSync(fd)
  child.unref()
  Object.assign(entry, { pid: child.pid, preparing: false },
    dir === ROOT ? {} : { dir: path.relative(ROOT, dir), appPort: dev.port, devPid: dev.pid })
  writeRuns([...readRuns().filter((r) => r.key !== key), entry])
  child.on("exit", (code) => {
    console.log(`Factory: ${key} finished (exit ${code}).`)
    dropRun(key)
    if (dev) {
      note(log, `Stopping the worktree's dev server on :${dev.port} (the next build there starts it again).`)
      stopDev(dev.pid)
    }
    // factory.mjs reports how it ended; if it died before it could, finish it here.
    const started = Date.parse(entry.started)
    setTimeout(() => {
      if (!(reported.get(key) >= started)) finishFactory(key, { code, log: entry.log }).catch(() => {})
    }, 1500)
  })
  console.log(`Factory: ${key} was in ${READY}, so it's being built now${dir === ROOT ? "" : ` in ${path.relative(ROOT, dir)} (app :${dev.port})`} (pid ${child.pid}, log ${entry.log}).`)
}

let boardPort = 4000
function startFactoryLoop(port) {
  boardPort = port
  const state = factoryState()
  if (!state) return
  for (const r of state.runs) {
    console.log(`Factory: ${r.key} is still being built${r.dir ? " in " + r.dir : ""} (pid ${r.pid}); following its log.`)
    tail(path.join(ROOT, r.log), r.key)
  }
  if (state.off) console.log(`Factory: won't start stories yet: ${state.off}.`)
  else if (!state.runs.length) console.log(`Factory: on. A story moved to ${READY} is built automatically: up to ${SLOTS} at once, one per epic, the second in a worktree of its own.`)
  setInterval(() => dispatch(port), 3000).unref()
  dispatch(port)
}

// ---------------------------------------------------------------- start
// The board server already on this port, if it serves this repo: { version, pid }. Another copy of
// the repo (a second clone or worktree) may hold the port: that board isn't ours, so start our own
// on the next free port instead of reusing it.
async function ourServer(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(800) })
    const body = await r.json()
    return body && body.board === true && body.root === ROOT ? body : null
  } catch {
    return null
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function listen(port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      handle(req, res, port).catch((err) => {
        const status = err instanceof HttpError ? err.status : 500
        if (!(err instanceof HttpError)) console.error(err)
        if (!res.headersSent) send(res, status, { error: err.message })
        else res.end()
      })
    })
    server.once("error", reject)
    server.listen(port, "127.0.0.1", () => resolve(server))
  })
}

for (let port = FIRST_PORT; port < FIRST_PORT + 10; port++) {
  const running = await ourServer(port)
  if (running && running.version === BOARD_VERSION) {
    console.log(`Board server ${BOARD_VERSION} already running: http://localhost:${port}`)
    process.exit(0)
  }
  if (running) {
    // A board server from an older checkout: it would answer /api/health and 404 everything newer.
    // Replace it rather than leaving it running.
    console.log(`Replacing an older board server (${running.version || "no version"}, pid ${running.pid ?? "?"}) on port ${port}.`)
    try {
      const pid = running.pid ?? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")).pid
      process.kill(pid)
    } catch {
      console.error(`Couldn't stop it. Stop it yourself (Ctrl+C in its terminal), then run pnpm board again.`)
      process.exit(1)
    }
    for (let i = 0; i < 30 && (await ourServer(port)); i++) await sleep(100)
  }
  try {
    await listen(port)
    fs.writeFileSync(STATE_FILE, JSON.stringify({ port, pid: process.pid, root: ROOT }) + "\n")
    const cleanup = () => {
      try {
        const state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
        if (state.pid === process.pid) fs.rmSync(STATE_FILE, { force: true })
      } catch {}
      process.exit(0)
    }
    process.on("SIGINT", cleanup)
    process.on("SIGTERM", cleanup)
    console.log(`Board server ${BOARD_VERSION}: http://localhost:${port}  (${ROOT})`)
    startFactoryLoop(port)
    break
  } catch (err) {
    if (err.code !== "EADDRINUSE") throw err
    if (port === FIRST_PORT + 9) {
      console.error(`Ports ${FIRST_PORT}-${port} are all taken. Try: pnpm board --port 5000`)
      process.exit(1)
    }
  }
}
