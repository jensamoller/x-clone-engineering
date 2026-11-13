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
 *   GET  /api/health                         { ok, board: true, port, root }
 *   GET  /api/board                          the full board (same data as docs/tracker/board-data.js)
 *   POST /api/items/:key/comments            { author, role?, body, attachments? } → the saved comment
 *   POST /api/items/:key/status              { status, role, from?, author?, comment? } → the updated item
 *        status is one of: New, In Progress, In Review, In QA, In Acceptance, Done
 *        role decides which moves are allowed (the board and the skills use the same rules):
 *          Developer  New, In Progress, In Review
 *          QA         In Review, In QA, In Acceptance, and push back to In Progress
 *          PO         In Acceptance, Done, and push back to In Progress
 *        A push back needs a comment (the reason), saved with the move. `from` is the column the
 *        caller expects the item to be in: if someone moved it since, the move is refused (409).
 *        Without a role (older tools) any move is allowed except to Done, which only a PO makes.
 *        An epic's status can't be set: it follows its stories.
 *   POST /api/items/:key/attachments?name=…  raw file body → { path } under docs/qa/<KEY>/
 *   PUT  /api/items/:key/design   {note?, screens: [{title, html, images?}]}  → the ticket's design
 *        (from /design: paths under docs/designs/, the HTML must exist; replaces the old one)
 *
 * Every write re-reads docs/tracker/board-data.js, applies one change and atomically replaces the
 * file, one write at a time — so humans on the board and AI tools never overwrite each other.
 * Plain Node, no dependencies.
 */
import http from "node:http"
import fs from "node:fs"
import fsp from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const args = process.argv.slice(2)
const argValue = (name) => {
  const i = args.indexOf(name)
  return i !== -1 ? args[i + 1] : undefined
}

const ROOT = path.resolve(argValue("--root") ?? path.dirname(fileURLToPath(import.meta.url)))
const DATA_FILE = path.join(ROOT, "docs", "tracker", "board-data.js")
const QA_DIR = path.join(ROOT, "docs", "qa")
const STATE_FILE = path.join(ROOT, ".board-server.json")
const FIRST_PORT = Number(argValue("--port") ?? process.env.BOARD_PORT ?? 4000)
const STATUSES = ["New", "In Progress", "In Review", "In QA", "In Acceptance", "Done"]
// Who may move a ticket where. board.html has the same table; keep them identical.
const ROLE_COLUMNS = {
  Developer: ["New", "In Progress", "In Review"],
  QA: ["In Review", "In QA", "In Acceptance"],
  PO: ["In Acceptance", "Done"],
}
const PUSH_BACK_TO = "In Progress"

// "ok", "push-back" (needs a comment) or "no".
function moveRule(role, from, to) {
  const cols = ROLE_COLUMNS[role] || []
  if (cols.includes(from) && cols.includes(to)) return "ok"
  if (role !== "Developer" && to === PUSH_BACK_TO && cols.includes(from)) return "push-back"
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

// One write at a time, each on a fresh read of the file.
let queue = Promise.resolve()
function updateBoard(change) {
  const run = queue.then(async () => {
    const board = await readBoard()
    const result = change(board)
    await writeBoard(board)
    return result
  })
  queue = run.catch(() => {})
  return run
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
  if (!s.length || s.every((x) => x === "New")) return "New"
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

  if (req.method === "GET" && route === "/api/health") return send(res, 200, { ok: true, board: true, port, root: ROOT })
  if (req.method === "GET" && route === "/api/board") return send(res, 200, await readBoard())

  const d = route.match(/^\/api\/items\/([A-Za-z][A-Za-z0-9]*-\d+)\/design$/)
  if (d && req.method === "PUT") {
    const design = cleanDesign(await readJson(req))
    const saved = await updateBoard((board) => {
      const item = findItem(board, d[1])
      item.design = design
      touch(item)
      return item.design
    })
    return send(res, 200, saved)
  }

  const m = route.match(/^\/api\/items\/([A-Za-z][A-Za-z0-9]*-\d+)\/(comments|status|attachments)$/)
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
      const updated = await updateBoard((board) => {
        const item = findItem(board, key)
        if (item.type === "Epic") {
          throw new HttpError(400, `${key} is an epic: its status follows its stories, so move a story instead`)
        }
        const current = statusOf(item.status) ?? "New"
        if (expected && expected !== current) {
          throw new HttpError(409, `${key} is in ${current} now, not ${expected}: someone moved it, so leave it to them`)
        }
        if (role) {
          const rule = current === status ? "ok" : moveRule(role, current, status)
          if (rule === "no") throw new HttpError(403, `A ${role} can't move ${key} from ${current} to ${status}`)
          if (rule === "push-back" && !reason) {
            throw new HttpError(400, `Pushing ${key} back to ${PUSH_BACK_TO} needs a comment saying why`)
          }
        } else if (status === "Done" && current !== "Done") {
          throw new HttpError(403, `Only a PO moves a ticket to Done (send "role": "PO")`)
        }
        item.status = status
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
      return send(res, 200, updated)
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

// ---------------------------------------------------------------- start
async function isOurServer(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(800) })
    const body = await r.json()
    // Another copy of this repo (a second clone or worktree) may hold the port: that board isn't
    // ours, so start our own on the next free port instead of reusing it.
    return body && body.board === true && body.root === ROOT
  } catch {
    return false
  }
}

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
  if (await isOurServer(port)) {
    console.log(`Board server already running: http://localhost:${port}`)
    process.exit(0)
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
    console.log(`Board: http://localhost:${port}`)
    break
  } catch (err) {
    if (err.code !== "EADDRINUSE") throw err
    if (port === FIRST_PORT + 9) {
      console.error(`Ports ${FIRST_PORT}-${port} are all taken. Try: pnpm board --port 5000`)
      process.exit(1)
    }
  }
}
