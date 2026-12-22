//! Dep-graph invariant: nothing in `cipi-platform`'s own runtime graph
//! drags in `tokio`, `anyhow`, `reqwest`, or any OpenSSL/native-tls
//! variant. `tokio` already exists elsewhere in the workspace (via
//! `cipi-ipc`'s transport feature), so this assertion is scoped to
//! `cipi-platform`'s own reachable set. See [`cipi_depcheck`] for the
//! shared `cargo metadata` walk.

#[test]
fn no_forbidden_crates_in_runtime_graph() {
    cipi_depcheck::DepGraph::for_package("cipi-platform").assert_none_of(&[
        "tokio",
        "anyhow",
        "reqwest",
        "openssl",
        "openssl-sys",
        "native-tls",
    ]);
}
