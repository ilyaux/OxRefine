//! An OpenRefine workspace read in place: each `<id>.project` folder reads as the archive OpenRefine
//! exports of it (its export packs that folder), and Import → OpenRefine workspace knows which
//! projects were brought over before.
use ox_core::{dispatch, orproject, store::Store, Session};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/orproject")
}

/// The project folder an archive was made from: its files, unpacked under their archive names.
fn project_folder(archive: &Path, folder: &Path) {
    let u = ox_core::unpack::unpack(archive).unwrap();
    for (name, file) in &u.files {
        let to = folder.join(name);
        std::fs::create_dir_all(to.parent().unwrap()).unwrap();
        std::fs::copy(file, to).unwrap();
    }
}

#[test]
fn a_workspace_folder_reads_like_the_exported_archives_and_imports_once() {
    let ws = tempfile::tempdir().unwrap();
    let (plain, opaque) = (fixtures().join("archives/08.openrefine.tar.gz"), fixtures().join("extensions/opaque.openrefine.tar.gz"));
    project_folder(&plain, &ws.path().join("1700000000001.project"));
    project_folder(&opaque, &ws.path().join("1700000000002.project"));
    // what OpenRefine may leave beside its projects, and inside one while it saves
    std::fs::write(ws.path().join("workspace.json"), r#"{"projectIDs":[1700000000001,1700000000002]}"#).unwrap();
    std::fs::create_dir_all(ws.path().join("imports")).unwrap();
    std::fs::write(ws.path().join("1700000000001.project/data.temp.zip"), b"half written").unwrap();
    std::fs::write(ws.path().join("1700000000001.project/.DS_Store"), b"").unwrap();

    // a folder reads as its archive: the same history, cursor and data
    for (archive, folder) in [(&plain, "1700000000001.project"), (&opaque, "1700000000002.project")] {
        let (a, b) = (orproject::read(archive).unwrap(), orproject::read(&ws.path().join(folder)).unwrap());
        assert_eq!((&b.name, &b.history, b.cursor, b.first, b.last()), (&a.name, &a.history, a.cursor, a.first, a.last()), "{folder}");
        let (pa, pb) = (a.into_project().0, b.into_project().0);
        let rows = |p: &ox_core::Project| (0..p.table().rows).map(|r| p.table().columns.iter().map(|c| c.get(r).display()).collect::<Vec<_>>()).collect::<Vec<_>>();
        assert_eq!((pb.table().names.clone(), rows(&pb)), (pa.table().names.clone(), rows(&pa)), "{folder}");
        // leftovers from saving aren't project data; extension data still is, and is kept whole
        assert_eq!(pb.archive_warning().is_some(), pa.archive_warning().is_some(), "{folder}");
    }

    let data = tempfile::tempdir().unwrap();
    let mut s = Session::with_store(Store::open(data.path()).unwrap());
    let list = |s: &mut Session, path: &Path| -> Value { dispatch(s, "openrefine_workspace", json!({ "path": path })).unwrap()["data"].clone() };
    let found = list(&mut s, ws.path());
    assert_eq!(found["found"], true);
    let projects = found["projects"].as_array().unwrap();
    assert_eq!(projects.len(), 2, "only <id>.project folders: {found}");
    assert!(projects.iter().all(|p| p["imported"] == false && p["rows"].is_u64() && p["modified"].is_string()), "{found}");
    let first = projects.iter().find(|p| p["id"] == "1700000000001").unwrap().clone();
    assert_eq!(first["name"], orproject::read(&plain).unwrap().name);

    let opened = dispatch(&mut s, "import_project", json!({ "path": first["path"] })).unwrap()["data"].clone();
    let exported = dispatch(&mut Session::default(), "import_project", json!({ "path": plain })).unwrap()["data"].clone();
    for key in ["name", "columns", "rows", "history", "cursor"] {
        assert_eq!(opened[key], exported[key], "{key}");
    }
    let again = list(&mut s, ws.path());
    let imported: Vec<(&str, bool)> = again["projects"].as_array().unwrap().iter().map(|p| (p["id"].as_str().unwrap(), p["imported"] == true)).collect();
    assert!(imported.contains(&("1700000000001", true)) && imported.contains(&("1700000000002", false)), "{imported:?}");

    // the import wizard and `ox apply` take a project folder as they take its archive
    assert_eq!(ox_core::import::inspect(&ws.path().join("1700000000002.project")).unwrap()["format"], "openrefine-project");

    let missing = list(&mut s, &ws.path().join("elsewhere"));
    assert_eq!((missing["found"].clone(), missing["projects"].clone()), (json!(false), json!([])));
    assert!(orproject::default_workspace().ends_with(if cfg!(any(windows, target_os = "macos")) { "OpenRefine" } else { "openrefine" }));
}
