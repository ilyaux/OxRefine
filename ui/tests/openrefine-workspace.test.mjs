import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import vm from "node:vm"
import ts from "typescript"

// OpenRefineWorkspaceDialog rendered with a minimal React: state, effects, and plain element trees
function dialog(onImport) {
  const hooks = [], requests = []
  let cursor = 0, dirty = true, effects = [], view, closed = 0
  const react = {
    useState(initial) {
      const i = cursor++
      hooks[i] ??= { value: initial }
      return [hooks[i].value, (next) => {
        const value = typeof next === "function" ? next(hooks[i].value) : next
        if (!Object.is(value, hooks[i].value)) { hooks[i].value = value; dirty = true }
      }]
    },
    useEffect(effect, deps) {
      const i = cursor++
      if (!hooks[i]) { hooks[i] = { deps }; effects.push(effect) }
    },
  }
  const exports = {}, jsx = (type, props) => ({ type, props })
  const code = ts.transpileModule(readFileSync(new URL("../src/Dialogs.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  vm.runInNewContext(code, {
    exports,
    require(name) {
      if (name === "react") return react
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx }
      if (name === "@/api") return { call: (cmd, args) => new Promise((resolve, reject) => requests.push({ cmd, args, resolve, reject })) }
      if (name === "@/grel-docs.json") return { functions: {} }
      if (name === "@/lib/utils") return { cn: (...s) => s.filter(Boolean).join(" ") }
      return new Proxy({}, { get: (_, key) => String(key) })
    },
  })
  const props = { onImport, onClose: () => closed++ }
  function flush() {
    for (let count = 0; dirty; count++) {
      assert(count < 20, "dialog settles")
      dirty = false; cursor = 0
      view = exports.OpenRefineWorkspaceDialog(props)
      const queued = effects; effects = []
      queued.forEach((f) => f())
    }
  }
  flush()
  return {
    requests, flush,
    get view() { return view },
    get closed() { return closed },
    async reply(i, data) { requests[i].resolve({ data, ms: 1 }); await new Promise((r) => setTimeout(r)); flush() },
  }
}
// values made inside the vm have its prototypes; compare them as JSON
const plain = (v) => JSON.parse(JSON.stringify(v))
const nodes = (n) => Array.isArray(n) ? n.flatMap(nodes) : n && typeof n === "object" ? [n, ...nodes(n.props?.children)] : []
const text = (n) => n == null || n === false ? "" : Array.isArray(n) ? n.map(text).join("") : typeof n === "object" ? text(n.props?.children) : String(n)
const importButton = (d) => nodes(d.view).find((n) => n.type === "Button" && text(n).startsWith("Import "))
const workspace = {
  path: "/home/me/.local/share/openrefine",
  found: true,
  projects: [
    { path: "/w/1.project", id: "1", name: "Birds", rows: 1200, modified: "2026-11-20T10:00:00Z", imported: false },
    { path: "/w/2.project", id: "2", name: "Books", rows: 9, modified: "2026-11-19T10:00:00Z", imported: true },
    { path: "/w/3.project", id: "3", name: "Trees", imported: false },
  ],
}

test("the workspace dialog opens on OpenRefine's own folder and imports the projects not imported before, in turn", async () => {
  const imported = []
  const d = dialog(async (path) => { imported.push(path) })
  assert.deepEqual(plain(d.requests.map((r) => [r.cmd, r.args])), [["openrefine_workspace", { path: "" }]])
  await d.reply(0, workspace)
  assert.equal(nodes(d.view).find((n) => n.props?.id === "orw-folder").props.value, workspace.path)
  assert.match(text(d.view), /imported before · 9 rows · 2026-11-19/)
  assert.equal(text(importButton(d)), "Import 2 projects")
  await importButton(d).props.onClick()
  d.flush()
  assert.deepEqual(imported, ["/w/1.project", "/w/3.project"])
  assert.equal(d.closed, 1)
})

test("a failed project keeps the dialog open with the reason, and the list is read again", async () => {
  const d = dialog(async (path) => { if (path === "/w/3.project") throw new Error("damaged project archive") })
  await d.reply(0, workspace)
  nodes(d.view).find((n) => n.props?.id === "orw-all").props.onCheckedChange(true)
  d.flush()
  assert.equal(text(importButton(d)), "Import 3 projects")
  await importButton(d).props.onClick()
  d.flush()
  assert.equal(d.closed, 0)
  assert.deepEqual(plain(d.requests.at(-1).args), { path: workspace.path })
  await d.reply(1, { ...workspace, projects: workspace.projects.map((p) => ({ ...p, imported: p.id !== "3" })) })
  assert.match(JSON.stringify(nodes(d.view).find((n) => n.type === "FieldError").props.errors), /Trees: damaged project archive/)
  assert.equal(text(importButton(d)), "Import 1 project", "only the one that failed is ticked")
})

test("without a workspace there the dialog says where OpenRefine keeps it, and a typed folder is listed", async () => {
  const d = dialog(async () => {})
  await d.reply(0, { path: "C:\\Users\\me\\AppData\\Roaming\\OpenRefine", found: false, projects: [] })
  assert.match(text(d.view), /No OpenRefine workspace here.*-d/)
  assert.equal(importButton(d).props.disabled, true)
  nodes(d.view).find((n) => n.props?.id === "orw-folder").props.onChange({ target: { value: "D:\\refine-data" } })
  d.flush()
  nodes(d.view).find((n) => n.type === "form").props.onSubmit({ preventDefault() {} })
  assert.deepEqual(plain(d.requests.at(-1).args), { path: "D:\\refine-data" })
})
