//! The languages that are read, and with which grammar.

use tree_sitter::Language;

/// A language.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Lang {
    /// PHP.
    Php,
    /// A view of Laravel.
    Blade,
    /// JavaScript, with JSX.
    JavaScript,
    /// TypeScript.
    TypeScript,
    /// TypeScript with JSX.
    Tsx,
    /// A component: its script, and what its template mentions.
    Vue,
    /// Rust.
    Rust,
    /// Go.
    Go,
    /// Python.
    Python,
    /// Ruby.
    Ruby,
    /// Java.
    Java,
}

/// Languages that can use what the others define.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Family {
    /// PHP and Blade.
    Php,
    /// Everything that becomes JavaScript.
    Js,
    /// Rust.
    Rust,
    /// Go.
    Go,
    /// Python.
    Python,
    /// Ruby.
    Ruby,
    /// Java.
    Java,
}

impl Lang {
    /// The language of a file, by its name.
    pub fn of(path: &str) -> Option<Self> {
        let name = path.rsplit('/').next().unwrap_or(path);
        if name.ends_with(".blade.php") {
            return Some(Self::Blade);
        }
        let (stem, extension) = name.rsplit_once('.')?;
        if stem.to_ascii_lowercase().ends_with(".min") {
            return None;
        }
        Some(match extension.to_ascii_lowercase().as_str() {
            "php" | "phtml" | "inc" | "module" => Self::Php,
            "js" | "jsx" | "mjs" | "cjs" => Self::JavaScript,
            "ts" | "mts" | "cts" => Self::TypeScript,
            "tsx" => Self::Tsx,
            "vue" | "svelte" => Self::Vue,
            "rs" => Self::Rust,
            "go" => Self::Go,
            "py" | "pyi" => Self::Python,
            "rb" | "rake" => Self::Ruby,
            "java" => Self::Java,
            _ => return None,
        })
    }

    /// What it can share code with.
    pub fn family(self) -> Family {
        match self {
            Self::Php | Self::Blade => Family::Php,
            Self::JavaScript | Self::TypeScript | Self::Tsx | Self::Vue => Family::Js,
            Self::Rust => Family::Rust,
            Self::Go => Family::Go,
            Self::Python => Family::Python,
            Self::Ruby => Family::Ruby,
            Self::Java => Family::Java,
        }
    }

    /// Its grammar. The PHP of a view has no `<?php`.
    pub fn grammar(self) -> Language {
        match self {
            Self::Php => tree_sitter_php::LANGUAGE_PHP.into(),
            Self::Blade => tree_sitter_php::LANGUAGE_PHP_ONLY.into(),
            Self::JavaScript => tree_sitter_javascript::LANGUAGE.into(),
            Self::TypeScript | Self::Vue => tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
            Self::Tsx => tree_sitter_typescript::LANGUAGE_TSX.into(),
            Self::Rust => tree_sitter_rust::LANGUAGE.into(),
            Self::Go => tree_sitter_go::LANGUAGE.into(),
            Self::Python => tree_sitter_python::LANGUAGE.into(),
            Self::Ruby => tree_sitter_ruby::LANGUAGE.into(),
            Self::Java => tree_sitter_java::LANGUAGE.into(),
        }
    }
}
