# Moving projects and recipes

You don't have to choose between the two tools. Recipes and whole projects move between OpenRefine and OxRefine in both directions.

## Projects

### From OpenRefine to OxRefine

1. In OpenRefine, open the project and choose **Export → OpenRefine project archive to file**. You get a `.openrefine.tar.gz` file.
2. In OxRefine, choose **Open an OpenRefine project** on the home screen (or **Import → OpenRefine project…** in a project) and pick that file.

The project opens with its data, stars, flags, reconciliation data and **its undo history**: every step can be undone and redone as it could in OpenRefine. OxRefine rebuilds each step from OpenRefine's own change records, then checks that redoing the step gives OpenRefine's result.

A step that OxRefine can't redo, such as an operation from an extension it doesn't support yet, is merged into the starting data together with everything before it. You then see the data exactly as OpenRefine had it; only that part of the history can't be undone. OxRefine tells you when this happens and why.

### All of OpenRefine's projects at once

OxRefine can also read OpenRefine's workspace folder directly, so nothing needs exporting. Close OpenRefine first, so its last changes are saved, then choose **From an OpenRefine workspace** on the home screen (or **Import → OpenRefine workspace…**). The dialog lists the projects there with their names, sizes and dates; tick the ones to bring over and choose **Import**.

| System | OpenRefine's workspace folder |
| --- | --- |
| Windows | `%APPDATA%\OpenRefine` |
| macOS | `~/Library/Application Support/OpenRefine` |
| Linux | `~/.local/share/openrefine` (or `$XDG_DATA_HOME/openrefine`) |

OxRefine opens that folder by default. If OpenRefine was started with `-d` (or `refine.data_dir`), type that folder instead. Each project arrives exactly as from its archive, with its history; the workspace itself is only read. Projects imported before are marked and start unticked, so running it again brings over only the new ones.

On a server, the same works without the app:

```
ox import-openrefine                                # OpenRefine's own workspace, into OxRefine's data folder
ox import-openrefine /srv/openrefine --data /srv/oxrefine
```

It prints a line for each project and skips those imported before. Stop `ox serve` on that data folder first, or use the dialog in its page.

### Projects with additional extension data

A Wikibase schema is not extra data: OxRefine reads it, keeps it with each step of the history and writes it back, so such a project exports normally. When an archive contains data OxRefine cannot interpret, such as other extensions' overlay models or extra files, OxRefine keeps an untouched copy of the entire source archive with the saved project. This also preserves unsupported history and survives an app restart. A warning stays visible while the project is open.

If its table, history and project metadata remain unchanged, **Export → OpenRefine project** returns that original archive. After changes, this export is refused before touching the destination file: unknown extension data may refer to rows or columns that have changed. You can still export the edited table as CSV or Excel, and use **Export preserved original** in the warning bar to retrieve the untouched archive separately. That original does not include changes made in OxRefine.

This preserves data; it does not run the extension or make its schemas editable. Missing or damaged preserved archives cause an error instead of being silently discarded.

### From OxRefine to OpenRefine

Choose **Export → OpenRefine project** and import the file in OpenRefine with **Import project**. OpenRefine opens it with OxRefine's full history, and each step can be undone there.

Every archive in OxRefine's test suite is checked this way in a real OpenRefine 3.10.1, with every undo step compared.

## Recipes

A recipe is the list of operations OpenRefine shows under **Undo / Redo → Extract**, as JSON. OxRefine reads and writes the same JSON, including the facets each step was limited to.

- **Use an OpenRefine recipe in OxRefine:** choose **Recipe → Apply a recipe…** and paste the JSON or pick a file.
- **Save an OxRefine recipe:** choose **Recipe** in the top bar, tick the steps to keep, and copy or save the JSON. OpenRefine's **Apply…** accepts it.
- **Run a recipe without opening the app:**

  ```bash
  ox apply recipe.json input.csv -o cleaned.csv
  ```

  The input and the output can also be OpenRefine project archives.

### Reusing a recipe on another file

A recipe refers to columns by name and can depend on their types, record boundaries and external services. Try it on a copy of the new input before relying on it in a pipeline. A missing column or unsupported expression language is an error; an expression's cell errors follow that operation's **On error** setting.

OxRefine validates the operation list before starting. If a supported operation fails while running, the earlier completed steps remain in the project's history. In the browser and desktop app those steps are saved, and the view refreshes to show them; undo them in **History** if needed. This is also true when a recipe is cancelled between steps. The error identifies the failing step and reports the earlier steps left applied. A recipe is not a transaction that rolls the whole table back.

OpenRefine checks some dependencies earlier: the reference rejects recipes with missing columns or unknown functions before applying any steps. OxRefine currently resolves these at each step, so a reused recipe can leave a partial result. See [the tested difference](differences.md#recipe-validation-and-partial-failures).

`ox apply` exits with a failure status and does not write the output when a step fails. Its partially transformed table exists only in that process. An existing output file is left untouched.

### What travels in a recipe

As in OpenRefine, a recipe contains the operations that act on the whole column or table: transforms, mass edits, splits, reconciliation and so on. Single-cell edits and starring or flagging one row are recorded in the history, but are not part of a recipe.

Steps that call a web service, such as fetching URLs, reconciling, or adding columns from a reconciliation service, contact the service again when a recipe is applied to new data, as they do in OpenRefine. Within a project, OxRefine keeps what the service answered, so undoing and redoing never asks again.
