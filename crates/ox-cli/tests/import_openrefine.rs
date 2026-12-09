//! `ox import-openrefine`: the projects of an OpenRefine workspace into a data folder, each once.
use std::{path::Path, process::Command};

#[test]
fn a_workspace_is_imported_once_and_the_log_says_what_happened() {
    let root = std::env::temp_dir().join(format!("ox-import-openrefine-{}", std::process::id()));
    let (ws, data) = (root.join("workspace"), root.join("data"));
    // OpenRefine's export packs the project folder, so unpacking one gives the folder back
    let archive = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/orproject/archives/08.openrefine.tar.gz");
    let u = ox_core::unpack::unpack(&archive).unwrap();
    for (name, file) in &u.files {
        let to = ws.join("1700000000001.project").join(name);
        std::fs::create_dir_all(to.parent().unwrap()).unwrap();
        std::fs::copy(file, to).unwrap();
    }
    let run = |workspace: &Path| {
        let out = Command::new(env!("CARGO_BIN_EXE_ox")).arg("import-openrefine").arg(workspace).arg("--data").arg(&data).output().unwrap();
        (out.status.success(), String::from_utf8_lossy(&out.stderr).into_owned())
    };
    let (ok, log) = run(&ws);
    assert!(ok && log.contains("1 project in") && log.contains("rename then transform: 9 rows, 2 history steps") && log.contains("imported 1 project into"), "{log}");
    let (ok, log) = run(&ws);
    assert!(ok && log.contains("rename then transform: imported before, skipped") && log.contains("imported 0 projects into"), "{log}");
    let (ok, log) = run(&root.join("nowhere"));
    assert!(!ok && log.contains("no OpenRefine workspace at"), "{log}");
    std::fs::remove_dir_all(&root).ok();
}
