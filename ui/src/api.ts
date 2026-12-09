import { invoke } from "@tauri-apps/api/core"
import { open, save } from "@tauri-apps/plugin-dialog"

export type Summary = {
  id: string | null
  name: string
  columns: string[]
  rows: number
  history: string[]
  /** per step: whether it goes into an extracted recipe (single-cell edits do not, as in OpenRefine) */
  recipe: boolean[]
  cursor: number
  archiveWarning?: string | null
  /** the project has a Wikibase schema (OpenRefine's wikibase extension) */
  wikibaseSchema?: boolean
  recon?: Record<string, unknown>
}

/** What happened to an OpenRefine project's history on import. */
export type ImportReport = { merged: number; dropped: number; reason: string | null; warnings?: string[] }

/** OpenRefine project archives open with their history instead of going through the import wizard. */
export const isProjectArchive = (path: string) => /\.(tar\.gz|tgz)$/i.test(path)

export type ListFacet = {
  type: "list"
  name: string
  columnName: string
  expression: string
  selection: { v: { v: unknown; l: string } }[]
  selectBlank: boolean
  selectError: boolean
  invert: boolean
}
export type RangeFacet = {
  type: "range"
  name: string
  columnName: string
  expression: string
  from: number
  to: number
  selectNumeric: boolean
  selectNonNumeric: boolean
  selectBlank: boolean
  selectError: boolean
}
/** OpenRefine's timeline facet: dates from `from` to `to`, in milliseconds since 1970. */
export type TimeFacet = {
  type: "timerange"
  name: string
  columnName: string
  expression: string
  from: number
  to: number
  selectTime: boolean
  selectNonTime: boolean
  selectBlank: boolean
  selectError: boolean
}
export type TextFacet = {
  type: "text"
  name: string
  columnName: string
  query: string
  mode: "text" | "regex"
  caseSensitive: boolean
  invert: boolean
}
/** OpenRefine's scatterplot facet: rows whose (x, y) lies in a rectangle of the plot, as fractions of its side (y upwards). */
export type ScatterFacet = {
  type: "scatterplot"
  name: string
  cx: string
  cy: string
  /** the plot's side in pixels */
  l: number
  ex: string
  ey: string
  dot: number
  dim_x: string
  dim_y: string
  r: string
  from_x: number
  to_x: number
  from_y: number
  to_y: number
}
export type Facet = ListFacet | TextFacet | RangeFacet | TimeFacet | ScatterFacet
export type Engine = { facets: Facet[]; mode: "row-based" | "record-based" }
/** Choices as [text, count, typed value], plus blank and error counts. */
/** `tooMany`: more choices than the facet choice limit (`limit`), so none are listed, as in OpenRefine. */
export type ListData = { distinct: number; choices: [string, number, unknown][]; blank: number; error: number; tooMany?: boolean; limit?: number }
export type RangeData = {
  min?: number
  max?: number
  step?: number
  bins?: number[]
  baseBins?: number[]
  numericCount: number
  nonNumericCount: number
  blankCount: number
  errorCount: number
  error?: string
}
export type TimeData = {
  min: number
  max: number
  step: number
  bins: number[]
  baseBins: number[]
  timeCount: number
  nonTimeCount: number
  blankCount: number
  errorCount: number
  baseTimeCount: number
}
/** A scatterplot's pixels (x, y pairs from 0 to l, y upwards): of the rows the other facets let through, and of every row. */
export type ScatterData = { l: number; min_x: number; max_x: number; min_y: number; max_y: number; points: number[]; all: number[]; error?: string }
export type FacetData = ListData | RangeData | TimeData | ScatterData | null

export const listFacet = (column: string, expression = "value"): ListFacet => ({
  type: "list", name: column, columnName: column, expression, selection: [], selectBlank: false, selectError: false, invert: false,
})
/** A numeric facet that starts by letting every number through; the panel narrows it. */
export const rangeFacet = (column: string, expression = "value"): RangeFacet => ({
  type: "range", name: column, columnName: column, expression, from: -Number.MAX_VALUE, to: Number.MAX_VALUE,
  selectNumeric: true, selectNonNumeric: true, selectBlank: true, selectError: true,
})
/** A timeline facet that starts by letting every date through. */
export const timeFacet = (column: string, expression = "value"): TimeFacet => ({
  type: "timerange", name: column, columnName: column, expression, from: -Number.MAX_VALUE, to: Number.MAX_VALUE,
  selectTime: true, selectNonTime: true, selectBlank: true, selectError: true,
})
/** A scatterplot facet on two columns, selecting nothing yet; drawn linear and unrotated, as OpenRefine filters. */
export const scatterFacet = (cx: string, cy: string, dot = 0.8): ScatterFacet => ({
  type: "scatterplot", name: `${cx} (x) vs. ${cy} (y)`, cx, cy, l: 150, ex: "value", ey: "value", dot,
  dim_x: "lin", dim_y: "lin", r: "none", from_x: 0, to_x: 1, from_y: 0, to_y: 1,
})
/** The columns a facet reads. */
export const facetColumns = (f: Facet) => (f.type === "scatterplot" ? [f.cx, f.cy] : [f.columnName])
export type Op = { op: string } & Record<string, unknown>

export const isTauri = "__TAURI_INTERNALS__" in window

// `ox serve --host`: the link carries a token; this tab keeps it and sends it with every request
export const linkToken = (search: string) => {
  // decodeURIComponent, not URLSearchParams: a token with + (base64) must not turn into a space
  const raw = /[?&]token=([^&#]*)/.exec(search)?.[1]
  try { return raw === undefined ? null : decodeURIComponent(raw) } catch { return raw ?? null }
}
const token = (() => {
  const q = linkToken(location.search)
  try {
    if (q) sessionStorage.setItem("ox-token", q)
    return q ?? sessionStorage.getItem("ox-token")
  } catch {
    return q
  }
})()
const auth: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}

type ProjectContext = { project: string | null; revision: string | null }
// A new page identity keeps duplicated tabs independent even when their sessionStorage was copied.
const browserSession = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
let projectContext: ProjectContext | undefined = (() => {
  try {
    const stored = JSON.parse(sessionStorage.getItem("ox-project-context") ?? "null")
    if (stored && (typeof stored.project === "string" || stored.project === null) && (typeof stored.revision === "string" || stored.revision === null)) return stored
  } catch { /* Storage may be disabled; this page still keeps its own selection. */ }
})()
let projectGeneration = 0
const libraryRevisions = new Map<string, string>()
const conflictListeners = new Set<(message: string) => void>()

export function onProjectConflict(listener: (message: string) => void) {
  conflictListeners.add(listener)
  return () => void conflictListeners.delete(listener)
}

function rememberContext(context: ProjectContext) {
  projectContext = context
  projectGeneration++
  try { sessionStorage.setItem("ox-project-context", JSON.stringify(context)) } catch { /* Selection remains usable without browser storage. */ }
}

const projectSelection = (cmd: string) => ["open", "import_project", "open_project", "commons_create", "database_create", "close", "summary"].includes(cmd)
const projectMetadata = (cmd: string) => ["rename_project", "set_project_info", "delete_project"].includes(cmd)
const projectMutation = (cmd: string) => ["apply", "apply_recipe", "goto"].includes(cmd) || projectMetadata(cmd)
const projectFree = (cmd: string) => ["inspect", "openrefine_workspace", "fixed_width_sample", "json_paths", "wikitext_tables", "paste", "recon_service", "recon_suggest", "fetch_url", "preview_import", "commons_prepare", "commons_preview", "database_profiles", "database_save_profile", "database_delete_profile", "database_test", "database_schema", "database_prepare", "database_preview", "storage_stats", "extensions", "reload_extensions", "wikibase_search", "wikibase_login", "wikibase_login_status", "wikibase_logout", "projects", "preferences", "set_preference", "processes", "cancel_process", "memory"].includes(cmd)

function superseded(): Error {
  const error = new Error("The project view changed while this request was running.")
  error.name = "ProjectContextChanged"
  return error
}

/** Browser (`ox serve`): send a file from this computer to the server, staged for the import wizard. */
export async function upload(file: File): Promise<{ path: string; name: string }> {
  // relative to the page, so a reverse proxy can serve the app under a sub-path
  const r = await fetch("upload", { method: "POST", headers: { ...auth, "X-File-Name": encodeURIComponent(file.name) }, body: file })
  const j = await r.json()
  if (!r.ok) throw new Error(String(j))
  return j.data
}

/** Browser: write a file with `write(path)` on the server, then download it to this computer. */
export async function saveToBrowser(name: string, write: (path: string) => Promise<void>) {
  const r = await fetch("stage", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ name }) })
  const j = await r.json()
  if (!r.ok) throw new Error(String(j))
  await write(j.data.path)
  const a = document.createElement("a")
  a.href = `download?path=${encodeURIComponent(j.data.path)}${token ? `&token=${encodeURIComponent(token)}` : ""}`
  a.download = name
  a.click()
}

// commands in flight, so the progress panel knows when to look for running jobs
let pending = 0
const pendingListeners = new Set<(n: number) => void>()
/** Follow the number of commands in flight; returns an unsubscribe function. */
export function onPending(f: (n: number) => void) {
  pendingListeners.add(f)
  f(pending)
  return () => void pendingListeners.delete(f)
}

/** One entry point for both the desktop app (Tauri IPC) and `ox serve` (HTTP). `quiet` calls (progress
 * polling) don't count as work in flight. */
export async function call<T = unknown>(cmd: string, args: object = {}, { quiet = false } = {}): Promise<{ data: T; ms: number }> {
  if (quiet) return send<T>(cmd, args)
  pending++
  pendingListeners.forEach((f) => f(pending))
  try {
    return await send<T>(cmd, args)
  } finally {
    pending--
    pendingListeners.forEach((f) => f(pending))
  }
}

async function send<T>(cmd: string, args: object): Promise<{ data: T; ms: number }> {
  if (isTauri) {
    try {
      return await invoke("ox", { cmd, args })
    } catch (e) {
      throw new Error(String(e))
    }
  }
  const selects = projectSelection(cmd)
  const generation = selects ? ++projectGeneration : projectGeneration
  const current = projectContext
  const target = projectMetadata(cmd) || cmd === "open_project" ? (args as { id?: string }).id : current?.project
  const revision = target && target !== current?.project ? libraryRevisions.get(target) : current?.revision
  const contextHeaders: Record<string, string> = { "X-Ox-Session": browserSession }
  if (target !== undefined) contextHeaders["X-Ox-Project"] = target ?? "none"
  if (revision) contextHeaders["X-Ox-Revision"] = revision
  const r = await fetch(`api/${cmd}`, {
    method: "POST",
    headers: { ...auth, ...contextHeaders, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  })
  const j = await r.json()
  if (!projectFree(cmd) && generation !== projectGeneration && !(projectMutation(cmd) && target === projectContext?.project && j?.code === "stale_project")) throw superseded()
  if (!r.ok) {
    if (j?.code === "stale_project" || j?.code === "project_gone") {
      if (j.code === "project_gone" && target === projectContext?.project) rememberContext({ project: null, revision: null })
      const message = String(j.message)
      conflictListeners.forEach((listener) => listener(message))
      const error = new Error(message)
      error.name = "ProjectConflict"
      throw error
    }
    throw new Error(typeof j?.message === "string" ? j.message : String(j))
  }
  if (cmd === "projects") {
    for (const project of j.data ?? []) {
      if (typeof project.id === "string" && typeof project.revision === "string") libraryRevisions.set(project.id, project.revision)
    }
  }
  if (!projectFree(cmd)) {
    if (!j.context) throw new Error("This server does not support browser project contexts. Reload with a matching OxRefine server build.")
    if (selects) rememberContext(j.context)
    else if (projectMutation(cmd)) {
      if (j.context.project) libraryRevisions.set(j.context.project, j.context.revision)
      if (target === current?.project) rememberContext(cmd === "delete_project" ? { project: null, revision: null } : j.context)
    }
  }
  return j
}

/** Native file dialogs in the desktop app; null in the browser (caller asks for a path). */
/** `"open"` picks a data file to import; anything else is the extension of a file to save. */
export async function pickFile(kind: string): Promise<string | null | undefined> {
  if (!isTauri) return undefined
  if (kind === "open") {
    const p = await open({
      filters: [
        { name: "Data files", extensions: ["csv", "tsv", "tab", "txt", "xlsx", "xlsm", "xls", "ods", "json", "jsonl", "ndjson", "xml", "marc", "mrc", "wiki", "wikitext", "px", "zip", "gz", "tgz", "tar"] },
        { name: "OpenRefine projects", extensions: ["gz", "tgz"] },
        { name: "All files", extensions: ["*"] },
      ],
    })
    return typeof p === "string" ? p : null
  }
  if (kind === "openrefine") return save({ filters: [{ name: "OpenRefine project", extensions: ["gz"] }], defaultPath: "project.openrefine.tar.gz" })
  return save({ filters: [{ name: kind.toUpperCase(), extensions: [kind] }] })
}
