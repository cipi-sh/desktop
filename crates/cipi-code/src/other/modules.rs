//! Where a module is: the text after `from`, or a path of names.

use crate::lang::Family;

/// A path without `.` and `..`.
pub fn tidy(path: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                out.pop();
            }
            part => out.push(part),
        }
    }
    out.join("/")
}

/// The folder of a path.
pub fn folder(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(folder, _)| folder)
}

/// A module, said from `path`. What is next to the file begins with `/`, and
/// is a path from the top of the site; the rest stays as it is written.
pub fn from(path: &str, written: &str, family: Family) -> String {
    let here = folder(path);
    match family {
        Family::Js if written.starts_with('.') => {
            format!("/{}", tidy(&format!("{here}/{written}")))
        }
        Family::Python if written.starts_with('.') => {
            let up = written.len() - written.trim_start_matches('.').len();
            let mut folder_ = here;
            for _ in 1..up {
                folder_ = folder(folder_);
            }
            let rest = written.trim_start_matches('.').replace('.', "/");
            format!("/{}", tidy(&format!("{folder_}/{rest}")))
        }
        _ => written.to_owned(),
    }
}

/// How well a file answers to a module. None: not at all.
pub fn fits(module: &str, path: &str) -> Option<usize> {
    let bare = path.rsplit_once('.').map_or(path, |(bare, _)| bare);
    let bare = ["/index", "/mod", "/__init__"]
        .iter()
        .find_map(|end| bare.strip_suffix(end))
        .unwrap_or(bare);
    if let Some(exact) = module.strip_prefix('/') {
        // A component is asked for with its extension, and a module of
        // TypeScript with the one it will have.
        let asked = exact
            .strip_suffix(".js")
            .or_else(|| exact.strip_suffix(".mjs"))
            .or_else(|| exact.strip_suffix(".ts"))
            .unwrap_or(exact);
        return (bare == asked || path == exact).then_some(1000);
    }
    let same = |a: &str, b: &str| {
        a.replace('-', "_")
            .eq_ignore_ascii_case(&b.replace('-', "_"))
    };
    let asked: Vec<&str> = module
        .split(['/', ':', '.'])
        .filter(|p| {
            !matches!(
                *p,
                "" | "@" | "~" | "crate" | "super" | "self" | "src" | "vue" | "js" | "ts"
            )
        })
        .collect();
    let has: Vec<&str> = bare.split('/').collect();
    let found = asked
        .iter()
        .filter(|p| has.iter().any(|h| same(h, p)))
        .count();
    let last = asked
        .last()
        .is_some_and(|l| has.iter().rev().take(2).any(|h| same(h, l)));
    if asked.is_empty() {
        return Some(0);
    }
    (found > 0).then_some(found * 10 + usize::from(last) * 20)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_what_is_next_to_a_file() {
        assert_eq!(
            from("resources/js/a.ts", "../x/./b", Family::Js),
            "/resources/x/b"
        );
        assert_eq!(
            from("shop/models/a.py", "..views.list", Family::Python),
            "/shop/views/list"
        );
        assert_eq!(from("shop/a.py", ".models", Family::Python), "/shop/models");
        assert_eq!(from("a.ts", "vue", Family::Js), "vue");
    }

    #[test]
    fn a_file_answers_to_a_module() {
        assert!(fits("/js/orders", "js/orders.ts").is_some());
        assert!(fits("/js/orders", "js/orders/index.ts").is_some());
        assert!(fits("/js/Cart.vue", "js/Cart.vue").is_some());
        assert!(fits("/js/orders.js", "js/orders.ts").is_some());
        assert!(fits("/js/orders", "js/old/orders.ts").is_none());
        assert!(
            fits("@/lib/money", "resources/js/lib/money.ts")
                > fits("@/lib/money", "resources/js/money.ts")
        );
        assert!(
            fits("crate::model", "src/model.rs") > fits("crate::model", "src/model/inner/a.rs")
        );
        assert!(fits("cipi_remote::ssh", "crates/cipi-remote/src/lib.rs").is_some());
        assert!(fits("react", "src/app.tsx").is_none());
    }
}
