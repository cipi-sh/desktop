//! Names in PHP: what a short one stands for, where it is written.

use std::collections::HashMap;

/// The namespace a piece of a file is in, and what it brings in.
#[derive(Debug, Clone, Default)]
pub struct Names {
    /// The namespace, without what is at its ends.
    pub space: String,
    classes: HashMap<String, String>,
    functions: HashMap<String, String>,
    constants: HashMap<String, String>,
}

/// What a `use` brings in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Brings {
    /// A class, or a namespace.
    Class,
    /// A function.
    Function,
    /// A constant.
    Constant,
}

/// The last piece of a name.
pub fn short(name: &str) -> &str {
    name.rsplit('\\').next().unwrap_or(name)
}

/// What comes before the last piece.
pub fn space(name: &str) -> &str {
    name.rsplit_once('\\').map_or("", |(space, _)| space)
}

/// A name in a namespace.
pub fn join(space: &str, name: &str) -> String {
    if space.is_empty() {
        name.to_owned()
    } else {
        format!("{space}\\{name}")
    }
}

/// Whether a type is one of PHP, which nobody writes.
pub fn built_in(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "int"
            | "integer"
            | "float"
            | "double"
            | "string"
            | "bool"
            | "boolean"
            | "array"
            | "iterable"
            | "callable"
            | "object"
            | "mixed"
            | "void"
            | "null"
            | "never"
            | "true"
            | "false"
            | "resource"
            | "scalar"
            | "numeric"
            | "list"
            | "class"
            | "literal"
            | "value"
            | "key"
            | "self"
            | "static"
            | "parent"
            | "this"
            | "no"
            | "covariant"
            | "contravariant"
            | "of"
            | "is"
            | "as"
    )
}

impl Names {
    /// A namespace that brings nothing in yet.
    pub fn of(space: impl Into<String>) -> Self {
        Self {
            space: space.into(),
            ..Self::default()
        }
    }

    /// Takes note of one `use`.
    pub fn bring(&mut self, what: Brings, full: &str, other: Option<&str>) {
        let full = full.trim_start_matches('\\').to_owned();
        let alias = other.unwrap_or_else(|| short(&full)).to_owned();
        match what {
            Brings::Class => self.classes.insert(alias.to_ascii_lowercase(), full),
            Brings::Function => self.functions.insert(alias.to_ascii_lowercase(), full),
            Brings::Constant => self.constants.insert(alias, full),
        };
    }

    /// What was brought in under a short name.
    pub fn brought(&self, alias: &str) -> Option<&str> {
        self.classes
            .get(&alias.to_ascii_lowercase())
            .map(String::as_str)
    }

    /// The full name of a class.
    pub fn class(&self, name: &str) -> String {
        if let Some(full) = name.strip_prefix('\\') {
            return full.to_owned();
        }
        let (first, rest) = name
            .split_once('\\')
            .map_or((name, None), |(f, r)| (f, Some(r)));
        if let (true, Some(rest)) = (first.eq_ignore_ascii_case("namespace"), rest) {
            return join(&self.space, rest);
        }
        match (self.brought(first), rest) {
            (Some(full), Some(rest)) => format!("{full}\\{rest}"),
            (Some(full), None) => full.to_owned(),
            (None, _) => join(&self.space, name),
        }
    }

    /// The names a function or a constant may have: PHP looks for it in the
    /// namespace, then outside of every one.
    pub fn loose(&self, name: &str, what: Brings) -> Vec<String> {
        if let Some(full) = name.strip_prefix('\\') {
            return vec![full.to_owned()];
        }
        if name.contains('\\') {
            return vec![self.class(name)];
        }
        let brought = match what {
            Brings::Constant => self.constants.get(name),
            _ => self.functions.get(&name.to_ascii_lowercase()),
        };
        if let Some(full) = brought {
            return vec![full.clone()];
        }
        if self.space.is_empty() {
            vec![name.to_owned()]
        } else {
            vec![join(&self.space, name), name.to_owned()]
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_what_a_short_name_stands_for() {
        let mut names = Names::of("App\\Models");
        names.bring(Brings::Class, "Illuminate\\Support\\Str", Some("S"));
        names.bring(Brings::Class, "\\Illuminate\\Support", None);
        names.bring(Brings::Function, "App\\helper", None);
        assert_eq!(names.class("S"), "Illuminate\\Support\\Str");
        assert_eq!(names.class("support\\Arr"), "Illuminate\\Support\\Arr");
        assert_eq!(names.class("User"), "App\\Models\\User");
        assert_eq!(names.class("\\DateTime"), "DateTime");
        assert_eq!(names.class("namespace\\User"), "App\\Models\\User");
        assert_eq!(names.loose("Helper", Brings::Function), ["App\\helper"]);
        assert_eq!(
            names.loose("strlen", Brings::Function),
            ["App\\Models\\strlen", "strlen"]
        );
    }
}
