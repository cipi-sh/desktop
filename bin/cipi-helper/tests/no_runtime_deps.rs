//! Dep-graph invariant: nothing in `cipi-helper`'s own runtime graph
//! drags in `tokio`, `reqwest`, or any OpenSSL/native-tls variant.
//! `anyhow` is allowed in binaries per project convention. See
//! [`cipi_depcheck`] for the shared `cargo metadata` walk.

#[test]
fn no_forbidden_crates_in_runtime_graph() {
    cipi_depcheck::DepGraph::for_package("cipi-helper").assert_none_of(&[
        "tokio",
        "reqwest",
        "openssl",
        "openssl-sys",
        "native-tls",
    ]);
}
