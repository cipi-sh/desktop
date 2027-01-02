//! What an editor asks: where is this from, who uses it, what comes from it.

use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::sync::Arc;

use serde::Serialize;

use crate::file::pascal;
use crate::lang::{Family, Lang};
use crate::laravel;
use crate::model::{Def, Kind, Role, Seen, Tie, Ty, Want, What};
use crate::other::modules::{fits, folder};
use crate::php::names::short;
use crate::project::{last, Place, Project};
use crate::solve::Here;
use crate::text::{cut, squeezed, Lines};

/// A piece of a file, the way an editor says it: everything from 1.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Spot {
    /// The path from the top of the site.
    pub path: String,
    /// The line.
    pub line: usize,
    /// The column, in UTF-16.
    pub column: usize,
    /// How long it is, in UTF-16.
    pub length: usize,
    /// The line, as it is written.
    pub text: String,
    /// What it is.
    pub kind: Option<Kind>,
    /// Its name.
    pub name: String,
    /// What it is in: a class, a namespace.
    pub inside: String,
    /// Part of the site, and not of what it is made with.
    pub ours: bool,
}

/// What is under the cursor.
#[derive(Debug, Clone, Default, Serialize)]
pub struct About {
    /// Its name.
    pub name: String,
    /// What it is.
    pub kind: Option<Kind>,
    /// What it is in.
    pub inside: String,
    /// Its first line, with its types.
    pub says: String,
    /// What its comment says.
    pub about: String,
    /// A class: the first line of what makes one.
    pub makes: String,
    /// Where the name under the cursor is.
    pub at: Option<Spot>,
    /// Where it is defined. More than one when nothing says which.
    pub spots: Vec<Spot>,
    /// Whether it is known, or only the same name.
    pub sure: bool,
    /// The cursor is on the definition itself.
    pub here: bool,
    /// It is a part of PHP: its page of the manual.
    pub manual: Option<String>,
    /// It is in a package that is not read.
    pub package: Option<String>,
    /// What a class has above it and below.
    pub above: usize,
    /// How many come from it.
    pub below: usize,
}

/// A use of something.
#[derive(Debug, Clone, Serialize)]
pub struct Use {
    /// Where.
    #[serde(flatten)]
    pub spot: Spot,
    /// Whether it is that one, or something with the same name that nobody
    /// says what it is.
    pub sure: bool,
    /// How: a definition, an import, a comment.
    pub how: How,
}

/// How something is used.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum How {
    /// It is defined there.
    Defined,
    /// Another class writes it again.
    Again,
    /// It is brought into the file.
    Imported,
    /// It is used.
    Used,
}

/// What uses something.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Uses {
    /// Its name.
    pub name: String,
    /// What it is.
    pub kind: Option<Kind>,
    /// Every use.
    pub uses: Vec<Use>,
    /// How many files were looked at.
    pub files: usize,
}

/// A class in a tree of classes.
#[derive(Debug, Clone, Serialize)]
pub struct Branch {
    /// Where it is, if it is anywhere.
    pub spot: Option<Spot>,
    /// Its name.
    pub name: String,
    /// What it is in.
    pub inside: String,
    /// How it is tied to the one it is under.
    pub tie: Option<Tie>,
    /// What is above it, or below.
    pub more: Vec<Branch>,
}

/// What a class comes from, and what comes from it.
#[derive(Debug, Clone, Serialize)]
pub struct Family_ {
    /// The class.
    pub me: Branch,
    /// What it comes from.
    pub above: Vec<Branch>,
    /// What comes from it.
    pub below: Vec<Branch>,
}

/// A definition in the list of a file.
#[derive(Debug, Clone, Serialize)]
pub struct Line {
    /// Where.
    #[serde(flatten)]
    pub spot: Spot,
    /// Its first line.
    pub says: String,
    /// How deep it is.
    pub depth: usize,
    /// The last line of it.
    pub end: usize,
    /// How many classes write it again, or come from it.
    pub below: usize,
    /// It writes again something that is above.
    pub above: bool,
}

/// What a name turned out to be.
#[derive(Debug, Clone, Default)]
pub struct Target {
    /// Where it is defined.
    pub places: Vec<Place>,
    /// Whole files: a view, a component.
    pub files: Vec<String>,
    /// Pieces of files that are not definitions of a language: a route.
    pub spots: Vec<(String, usize, usize)>,
    /// A variable: its scope.
    pub variable: Option<Range<usize>>,
    /// It is known, not guessed from the name.
    pub sure: bool,
    /// A part of PHP.
    pub manual: Option<String>,
    /// A package.
    pub package: Option<String>,
}

impl Target {
    fn sure(places: Vec<Place>) -> Self {
        Self {
            sure: !places.is_empty(),
            places,
            ..Self::default()
        }
    }
    fn nothing(&self) -> bool {
        self.nothing_found()
    }

    /// Whether it is nowhere.
    pub fn nothing_found(&self) -> bool {
        self.places.is_empty()
            && self.files.is_empty()
            && self.spots.is_empty()
            && self.variable.is_none()
    }
}

/// What is mentioned at a byte: what ends there counts too.
pub fn at(seen: &[Seen], byte: usize) -> Option<&Seen> {
    let inside = |s: &&Seen| s.at.start <= byte && byte <= s.at.end;
    let found: Vec<&Seen> = seen.iter().filter(inside).collect();
    let on = found.iter().filter(|s| byte < s.at.end);
    // `a.b`: between the two, the second. The shortest is the most precise.
    on.min_by_key(|s| s.at.len())
        .or_else(|| found.iter().min_by_key(|s| s.at.len()))
        .copied()
}

impl Project {
    /// What a mention of a file is of.
    pub fn target(&mut self, path: &str, seen: &Seen) -> Target {
        let Some(family) = Lang::of(path).map(Lang::family) else {
            return Target::default();
        };
        let here = Here::new(path, family);
        let mine = |def: usize| Place {
            path: Arc::from(path),
            def,
        };
        match &seen.what {
            What::Def(def) => Target::sure(vec![mine(*def)]),
            What::Class(name) | What::Import(name, _) => {
                let found = self.class(name, &here);
                if found.is_empty() && !name.contains('\\') {
                    return Target {
                        manual: Some(format!("class.{}", name.to_lowercase())),
                        ..Target::default()
                    };
                }
                Target::sure(found)
            }
            What::Function(names) => {
                let found = self.function(names, &here);
                if found.is_empty() {
                    let name = names
                        .last()
                        .map(|n| short(n).to_lowercase().replace('_', "-"));
                    return Target {
                        manual: name.map(|n| format!("function.{n}")),
                        ..Target::default()
                    };
                }
                Target::sure(found)
            }
            What::Constant(names) => {
                for name in names {
                    let found = self.php(name, |k| k == Kind::Constant);
                    if !found.is_empty() {
                        return Target::sure(found);
                    }
                }
                Target::default()
            }
            What::Variable(scope) => Target {
                variable: Some(scope.clone()),
                sure: true,
                ..Target::default()
            },
            What::Member(of, want) => self.target_member(of, *want, &seen.name, &here),
            What::Text(text) => laravel::find(self, *text, &seen.name),
            What::Name(role) => self.target_name(&seen.name, *role, &here),
            What::Taken(module, name) => self.target_taken(module, name, &here),
        }
    }

    fn target_member(&mut self, of: &Ty, want: Want, name: &str, here: &Here) -> Target {
        let class = self.solve(of, here);
        if let Some(found) = self.member(&class, want, name, here) {
            return Target::sure(vec![found.place]);
        }
        if let Ty::Class(class, _) = &class {
            // The columns of a table are in no class.
            if here.family == Family::Php && want == Want::Property {
                let found = laravel::column(self, class, name);
                if !found.nothing() {
                    return found;
                }
            }
            if here.family == Family::Php {
                // It is known what it is asked to, and it does not have it.
                return Target::default();
            }
        }
        // Nobody says what it is asked to: everything with this name.
        let named = self.named(name, here.family).into_iter();
        let mut places: Vec<Place> = named
            .filter(|p| {
                self.def(p).is_some_and(|d| {
                    let member = d.inside.is_some() || d.full.is_empty();
                    member && (here.family != Family::Php || want.is(d.kind))
                }) && self.file(&p.path).is_some_and(|f| f.ours)
            })
            .collect();
        places.sort_by_key(|p| std::cmp::Reverse(crate::solve::near(&p.path, &here.path)));
        places.truncate(30);
        Target {
            places,
            ..Target::default()
        }
    }

    fn target_name(&mut self, name: &str, role: Role, here: &Here) -> Target {
        let found = self.other(name, here, |k| match role {
            Role::Type => k.holds() || k == Kind::Module,
            Role::Value => !matches!(k, Kind::Property | Kind::Case),
        });
        if found.is_empty() && here.family == Family::Js {
            let file = self.component(name);
            if !file.is_empty() {
                return Target {
                    files: file,
                    sure: true,
                    ..Target::default()
                };
            }
        }
        let same = found.first().is_some_and(|p| p.path == here.path);
        Target {
            sure: same || found.len() == 1,
            places: found,
            ..Target::default()
        }
    }

    fn component(&self, name: &str) -> Vec<String> {
        let mut out: Vec<String> = self
            .files()
            .filter(|(p, f)| {
                let file = p.rsplit('/').next().unwrap_or(p);
                f.family == Family::Js
                    && file
                        .rsplit_once('.')
                        .is_some_and(|(stem, _)| pascal(stem) == name)
            })
            .map(|(p, _)| p.to_string())
            .collect();
        out.sort();
        out
    }

    fn target_taken(&mut self, module: &str, name: &str, here: &Here) -> Target {
        if !matches!(name, "*" | "default") {
            let found = self.other(&format!("{module}#{name}"), here, |_| true);
            if !found.is_empty() {
                return Target::sure(found);
            }
            // Rust and Python take modules in the same way as what is in them.
            let inner = match here.family {
                Family::Rust => format!("{module}::{name}"),
                _ => format!("{module}/{name}"),
            };
            let files = self.module(&inner, here);
            if !files.is_empty() && here.family != Family::Js {
                return Target {
                    files,
                    sure: true,
                    ..Target::default()
                };
            }
            // `export * from`: another file has it.
            if !self.module(module, here).is_empty() {
                let found = self.other(name, here, |_| true);
                return Target {
                    sure: found.len() == 1,
                    places: found,
                    ..Target::default()
                };
            }
        }
        let files = self.module(module, here);
        if files.is_empty() {
            let package = module.trim_start_matches('/');
            return Target {
                package: (!package.is_empty()).then(|| package.to_owned()),
                ..Target::default()
            };
        }
        if let Some(place) = files
            .first()
            .filter(|_| name == "default")
            .and_then(|f| self.given_by(f))
        {
            return Target::sure(vec![place]);
        }
        Target {
            files,
            sure: true,
            ..Target::default()
        }
    }

    /// What a file of JavaScript gives when nothing is asked by name.
    fn given_by(&self, path: &str) -> Option<Place> {
        const GIVES: &str = "export default";
        let text = self.text(path)?;
        let rest = cut(&text, text.find(GIVES)? + GIVES.len()..text.len());
        let start = text.len() - rest.trim_start().len();
        let word: String = rest
            .trim_start()
            .chars()
            .take_while(|c| c.is_alphanumeric() || matches!(c, '_' | '$'))
            .collect();
        let defs = self
            .file(path)?
            .defs
            .iter()
            .enumerate()
            .filter(|(_, d)| d.inside.is_none() && !d.at.is_empty());
        let mut defs: Vec<_> = defs
            .filter(|(_, d)| d.name == word || (d.whole.start <= start && start < d.at.start))
            .collect();
        defs.sort_by_key(|(_, d)| d.name != word);
        defs.first().map(|(def, _)| Place {
            path: path.into(),
            def: *def,
        })
    }

    /// The files of a module, the best first.
    fn module(&mut self, module: &str, here: &Here) -> Vec<String> {
        let key = (here.family, module.to_owned());
        if let Some(known) = self.modules.get(&key) {
            return known.clone();
        }
        let found = self.module_files(module, here);
        self.modules.insert(key, found.clone());
        found
    }

    fn module_files(&self, module: &str, here: &Here) -> Vec<String> {
        let mut all: Vec<(usize, String)> = self
            .files()
            .filter(|(_, f)| f.family == here.family)
            .filter_map(|(p, _)| Some((fits(module, p)?, p.to_string())))
            .filter(|(score, p)| {
                // A package of Go is a folder: any of its files will do.
                let last = module.rsplit(['/', ':', '.']).next().unwrap_or(module);
                *score >= 1000
                    || p.rsplit('/').take(2).any(|part| {
                        part.split('.')
                            .next()
                            .unwrap_or(part)
                            .eq_ignore_ascii_case(last)
                    })
            })
            .collect();
        all.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.len().cmp(&b.1.len())));
        let best = all.first().map_or(0, |a| a.0);
        all.into_iter()
            .filter(|(s, _)| *s == best)
            .map(|(_, p)| p)
            .take(1)
            .collect()
    }

    // ── Spots ───────────────────────────────────────────────────────────

    /// A piece of a file.
    pub fn spot(&self, path: &str, at: &Range<usize>, lines: Option<(&str, &Lines)>) -> Spot {
        let owned;
        let own;
        let (text, lines) = if let Some((text, lines)) = lines {
            (text, lines)
        } else {
            owned = self.text(path).unwrap_or_default();
            own = Lines::new(&owned);
            (owned.as_str(), &own)
        };
        let (line, column) = lines.place(text, at.start);
        Spot {
            path: path.to_owned(),
            line,
            column,
            length: cut(text, at.clone()).encode_utf16().count(),
            text: squeezed(lines.line(text, line), 240),
            kind: None,
            name: cut(text, at.clone()).to_owned(),
            inside: String::new(),
            ours: self.file(path).is_none_or(|f| f.ours),
        }
    }

    /// Where a definition is.
    pub fn spot_of(&self, place: &Place, lines: Option<(&str, &Lines)>) -> Option<Spot> {
        let def = self.def(place)?;
        let at = if def.at.is_empty() {
            def.whole.start..def.whole.start
        } else {
            def.at.clone()
        };
        let mut spot = self.spot(&place.path, &at, lines);
        spot.kind = Some(def.kind);
        spot.name.clone_from(&def.name);
        spot.inside = self.inside(place);
        Some(spot)
    }

    /// What a definition is in, in words.
    fn inside(&self, place: &Place) -> String {
        let Some(def) = self.def(place) else {
            return String::new();
        };
        if let Some(owner) = self.owner(place).and_then(|o| self.def(&o).cloned()) {
            return if owner.name.is_empty() {
                place.path.to_string()
            } else {
                owner.name
            };
        }
        match def.full.rsplit_once('\\') {
            Some((space, _)) => space.to_owned(),
            None => folder(&place.path).to_owned(),
        }
    }

    fn target_spots(&self, target: &Target) -> Vec<Spot> {
        let mut out: Vec<Spot> = target
            .places
            .iter()
            .filter_map(|p| self.spot_of(p, None))
            .collect();
        for path in &target.files {
            let mut spot = self.spot(path, &(0..0), None);
            spot.kind = Some(Kind::File);
            path.rsplit('/')
                .next()
                .unwrap_or(path)
                .clone_into(&mut spot.name);
            folder(path).clone_into(&mut spot.inside);
            out.push(spot);
        }
        for (path, from, to) in &target.spots {
            out.push(self.spot(path, &(*from..*to), None));
        }
        out
    }

    // ── Questions ───────────────────────────────────────────────────────

    /// What is at a place, and where it is from.
    pub fn about(&mut self, path: &str, line: usize, column: usize) -> Option<About> {
        self.refresh();
        let text = self.text(path)?;
        let lines = Lines::new(&text);
        let said = self.said(path)?;
        let seen = at(&said.seen, lines.byte(&text, line, column))?.clone();
        let target = self.target(path, &seen);
        let mut about = About {
            name: seen.name.clone(),
            at: Some(self.spot(path, &seen.at, Some((&text, &lines)))),
            sure: target.sure,
            manual: target.manual.clone(),
            package: target.package.clone(),
            ..About::default()
        };
        if let Some(scope) = &target.variable {
            about.kind = Some(Kind::Variable);
            let first = said
                .seen
                .iter()
                .find(|s| s.name == seen.name && s.what == What::Variable(scope.clone()));
            if let Some(first) = first {
                about.here = first.at == seen.at;
                let mut spot = self.spot(path, &first.at, Some((&text, &lines)));
                spot.kind = Some(Kind::Variable);
                about.says.clone_from(&spot.text);
                about.spots = vec![spot];
            }
            // A view says nothing of what it is given: who gives it does.
            if Lang::of(path) == Some(Lang::Blade) && !assigned(&text, &seen.name) {
                if let Some((_, file, at)) = self.given(path, &seen.name) {
                    let spot = self.spot(&file, &at, None);
                    about.says.clone_from(&spot.text);
                    about.here = false;
                    about.spots = vec![spot];
                }
            }
            return Some(about);
        }
        about.spots = self.target_spots(&target);
        about.here = matches!(seen.what, What::Def(_));
        if let Some(def) = target.places.first().and_then(|p| self.def(p)).cloned() {
            about.kind = Some(def.kind);
            about.says = def.says;
            about.about = def.about;
            about.name = def.name;
            about.inside = target
                .places
                .first()
                .map_or_else(String::new, |p| self.inside(p));
            if about.says.is_empty() {
                about.says.clone_from(&about.name);
            }
        } else if let Some(spot) = about.spots.first() {
            about.kind = spot.kind;
            about.says.clone_from(&spot.text);
        }
        if let (true, Some(place)) = (target.sure, target.places.first()) {
            about.makes = self.makes(place);
            about.below = self.again(place).len();
            about.above = self.first(place).len();
        }
        Some(about)
    }

    /// The first line of what makes one of a class.
    fn makes(&mut self, class: &Place) -> String {
        let holds = self.def(class).is_some_and(|d| d.kind.holds());
        if !holds {
            return String::new();
        }
        let mut all = vec![class.clone()];
        all.extend(self.ancestors(class));
        for one in all {
            let found = self.members(&one).into_iter().find_map(|m| {
                let def = self.def(&m)?;
                let makes = match def.name.as_str() {
                    "__construct" | "constructor" | "__init__" | "initialize" => true,
                    name => {
                        self.file(&m.path)?.family == Family::Java && name == self.def(&one)?.name
                    }
                };
                (makes && def.kind == Kind::Method).then(|| def.says.clone())
            });
            if let Some(found) = found {
                return found;
            }
        }
        String::new()
    }

    /// Where something is used, in the files of the site.
    pub fn uses(&mut self, path: &str, line: usize, column: usize) -> Option<Uses> {
        self.refresh();
        let text = self.text(path)?;
        let said = self.said(path)?;
        let seen = at(&said.seen, Lines::new(&text).byte(&text, line, column))?.clone();
        let target = self.target(path, &seen);
        Some(self.uses_of(path, &seen, &target))
    }

    /// The same, when it is already known what it is.
    pub fn uses_of(&mut self, path: &str, seen: &Seen, target: &Target) -> Uses {
        let mut out = Uses {
            name: seen.name.clone(),
            files: 1,
            ..Uses::default()
        };
        if let Some(scope) = &target.variable {
            out.kind = Some(Kind::Variable);
            let Some((said, text)) = self.said(path).zip(self.text(path)) else {
                return out;
            };
            let lines = Lines::new(&text);
            let what = What::Variable(scope.clone());
            let all = said
                .seen
                .iter()
                .filter(|s| s.name == seen.name && s.what == what);
            out.uses = all
                .enumerate()
                .map(|(i, s)| Use {
                    spot: self.spot(path, &s.at, Some((&text, &lines))),
                    sure: true,
                    how: if i == 0 { How::Defined } else { How::Used },
                })
                .collect();
            return out;
        }
        // Everything that is the same thing: a method is the one of its
        // interface too, and the ones that write it again.
        let mut same: HashSet<Place> = target.places.iter().cloned().collect();
        let first = target.places.first().cloned();
        let def = first.as_ref().and_then(|p| self.def(p)).cloned();
        out.kind = def
            .as_ref()
            .map(|d| d.kind)
            .or(target.files.first().map(|_| Kind::File));
        if let (true, Some(place), Some(def)) = (target.sure, &first, &def) {
            out.name.clone_from(&def.name);
            if def.inside.is_some() {
                for root in self.first(place) {
                    same.extend(self.again(&root));
                    same.insert(root);
                }
                same.extend(self.again(place));
            }
        }
        let name = out.name.clone();
        let mut words = vec![name.clone()];
        // A view is asked for with its name, and a component with its tag.
        words.extend(laravel::names_of(&target.files));
        let also = laravel::called(&name).filter(|_| out.kind == Some(Kind::Method));
        words.extend(also.clone());
        if let What::Text(_) = seen.what {
            words.push(seen.name.clone());
        }
        words.retain(|w| !w.is_empty());
        let family = Lang::of(path).map_or(Family::Php, Lang::family);
        let found = self.with(&words, &[family]);
        out.files = found.len();
        for file in found {
            let (Some(said), Some(text)) = (self.said(&file), self.text(&file)) else {
                continue;
            };
            let lines = Lines::new(&text);
            for each in &said.seen {
                let Some(sure) =
                    self.is_use(&file, each, seen, target, &same, (&name, also.as_deref()))
                else {
                    continue;
                };
                let how = match &each.what {
                    What::Def(i) => {
                        let place = Place {
                            path: file.clone(),
                            def: *i,
                        };
                        if target.places.contains(&place) {
                            How::Defined
                        } else {
                            How::Again
                        }
                    }
                    What::Import(..) => How::Imported,
                    What::Taken(..)
                        if is_import(
                            lines.line(&text, lines.place(&text, each.at.start).0),
                            family,
                        ) =>
                    {
                        How::Imported
                    }
                    _ => How::Used,
                };
                let mut spot = self.spot(&file, &each.at, Some((&text, &lines)));
                spot.inside = within(&said.defs, each.at.start);
                out.uses.push(Use { spot, sure, how });
            }
        }
        out.uses.sort_by(|a, b| {
            (!a.sure, &a.spot.path, a.spot.line, a.spot.column).cmp(&(
                !b.sure,
                &b.spot.path,
                b.spot.line,
                b.spot.column,
            ))
        });
        out
    }

    /// Whether a mention is of the same thing: None when it is not.
    fn is_use(
        &mut self,
        file: &str,
        each: &Seen,
        seen: &Seen,
        target: &Target,
        same: &HashSet<Place>,
        (name, also): (&str, Option<&str>),
    ) -> Option<bool> {
        if let (What::Text(a), What::Text(b)) = (&each.what, &seen.what) {
            return (a == b && each.name == seen.name).then_some(true);
        }
        // A class can have another name here: the full one says who it is.
        let whole = !target.files.is_empty();
        let named = each.name == name
            || also == Some(each.name.as_str())
            || match &each.what {
                What::Class(_) | What::Import(..) => true,
                // What is taken with no name of its own can be anything.
                What::Taken(_, taken) => taken == name || whole || taken == "default",
                What::Text(_) => whole,
                What::Member(..) => each.name.eq_ignore_ascii_case(name),
                _ => false,
            };
        if !named || matches!(each.what, What::Variable(_)) {
            return None;
        }
        if let What::Class(full) | What::Import(full, _) = &each.what {
            // `self` is the class too, and nobody looks for it.
            if matches!(each.name.as_str(), "self" | "static" | "parent") {
                return None;
            }
            let wanted = target.places.iter().any(|p| {
                self.def(p)
                    .is_some_and(|d| d.full.eq_ignore_ascii_case(full))
            });
            return wanted.then_some(true);
        }
        let found = self.target(file, each);
        if found.variable.is_some() {
            return None;
        }
        if !found.sure {
            // Nobody says what it is asked to, and the name is the same.
            let maybe = matches!(each.what, What::Member(..))
                && found.places.iter().any(|p| same.contains(p));
            return (maybe || (!target.sure && each.name == name)).then_some(false);
        }
        let hit = found.places.iter().any(|p| same.contains(p))
            || found.files.iter().any(|f| target.files.contains(f));
        hit.then_some(target.sure)
    }

    /// What a class comes from, and what comes from it.
    pub fn tree(&mut self, path: &str, line: usize, column: usize) -> Option<Family_> {
        self.refresh();
        let text = self.text(path)?;
        let said = self.said(path)?;
        let byte = Lines::new(&text).byte(&text, line, column);
        let class = at(&said.seen, byte).cloned().and_then(|s| {
            let target = self.target(path, &s);
            let place = target.places.first()?.clone();
            let owner = self.owner(&place);
            let holds = self.def(&place)?.kind.holds();
            if holds {
                Some(place)
            } else {
                owner
            }
        });
        // Nothing under the cursor: the class it is in.
        let class = class.or_else(|| {
            let all = said.defs.iter().enumerate();
            let inside = all.filter(|(_, d)| d.kind.holds() && d.whole.contains(&byte));
            inside
                .min_by_key(|(_, d)| d.whole.len())
                .map(|(def, _)| Place {
                    path: Arc::from(path),
                    def,
                })
        });
        let class = class.or_else(|| {
            let def = said
                .defs
                .iter()
                .position(|d| d.kind.holds() && !d.at.is_empty())?;
            Some(Place {
                path: Arc::from(path),
                def,
            })
        })?;
        let me = self.branch(&class, None);
        Some(Family_ {
            above: self.above(&class, 0),
            below: self.under(&class, &mut HashSet::from([class.clone()])),
            me,
        })
    }

    fn branch(&self, place: &Place, tie: Option<Tie>) -> Branch {
        let spot = self.spot_of(place, None);
        let name = spot.as_ref().map(|s| s.name.clone()).unwrap_or_default();
        Branch {
            name: if name.is_empty() {
                place.path.rsplit('/').next().unwrap_or_default().to_owned()
            } else {
                name
            },
            inside: self.inside(place),
            spot,
            tie,
            more: Vec::new(),
        }
    }

    /// The classes right above one. A name with no place is not in the site.
    fn parents(&mut self, class: &Place) -> Vec<(String, Tie, Option<Place>)> {
        let Some(family) = self.file(&class.path).map(|f| f.family) else {
            return Vec::new();
        };
        let parts = if family == Family::Php {
            vec![class.clone()]
        } else {
            let full = self.def(class).map(|d| d.full.clone()).unwrap_or_default();
            let mut all = self.class(
                &format!("={}#{full}", class.path),
                &Here::new(&class.path, family),
            );
            if all.is_empty() {
                all.push(class.clone());
            }
            all
        };
        let mut out: Vec<(String, Tie, Option<Place>)> = Vec::new();
        for part in parts {
            let here = Here::new(&part.path, family);
            for parent in self
                .def(&part)
                .map(|d| d.parents.clone())
                .unwrap_or_default()
            {
                let place = self.class(&parent.name, &here).into_iter().next();
                if !out.iter().any(|(n, _, _)| *n == parent.name) {
                    out.push((parent.name, parent.tie, place));
                }
            }
        }
        out
    }

    fn above(&mut self, class: &Place, deep: usize) -> Vec<Branch> {
        if deep > 20 {
            return Vec::new();
        }
        let parents = self.parents(class);
        parents
            .into_iter()
            .filter(|(_, tie, _)| *tie != Tie::Mixin)
            .map(|(name, tie, place)| match place {
                Some(place) => {
                    let mut branch = self.branch(&place, Some(tie));
                    branch.more = self.above(&place, deep + 1);
                    branch
                }
                None => Branch {
                    spot: None,
                    name: last(&name).to_owned(),
                    inside: name
                        .rsplit_once(['\\', '#'])
                        .map_or_else(String::new, |(s, _)| s.to_owned()),
                    tie: Some(tie),
                    more: Vec::new(),
                },
            })
            .collect()
    }

    /// The classes right below one.
    pub fn children(&mut self, class: &Place) -> Vec<(Place, Tie)> {
        let Some(name) = self.def(class).map(|d| d.full.clone()) else {
            return Vec::new();
        };
        let mut out: Vec<(Place, Tie)> = Vec::new();
        for place in self.below(&name) {
            let Some(family) = self.file(&place.path).map(|f| f.family) else {
                continue;
            };
            let here = Here::new(&place.path, family);
            let parents = self
                .def(&place)
                .map(|d| d.parents.clone())
                .unwrap_or_default();
            for parent in parents {
                if parent.tie == Tie::Mixin
                    || last(&parent.name).to_lowercase() != last(&name).to_lowercase()
                {
                    continue;
                }
                let hit = if family == Family::Php {
                    parent.name.eq_ignore_ascii_case(&name)
                } else {
                    self.class(&parent.name, &here).first() == Some(class)
                };
                if !hit {
                    continue;
                }
                // What is written outside of a type stands for the type.
                let part = self
                    .def(&place)
                    .is_some_and(|d| d.at.is_empty() && !d.name.is_empty());
                let place = if part {
                    let full = self.def(&place).map(|d| d.full.clone()).unwrap_or_default();
                    self.class(&full, &here)
                        .into_iter()
                        .next()
                        .unwrap_or_else(|| place.clone())
                } else {
                    place.clone()
                };
                if !out.iter().any(|(p, _)| *p == place) {
                    out.push((place, parent.tie));
                }
            }
        }
        out.extend(
            self.satisfies(class)
                .into_iter()
                .map(|p| (p, Tie::Implements)),
        );
        out.sort_by(|a, b| a.0.path.cmp(&b.0.path).then(a.0.def.cmp(&b.0.def)));
        out
    }

    /// In Go a type does what an interface asks when it has its methods:
    /// nobody writes it.
    fn satisfies(&mut self, class: &Place) -> Vec<Place> {
        let go = self
            .file(&class.path)
            .is_some_and(|f| f.family == Family::Go);
        if !go || self.def(class).is_none_or(|d| d.kind != Kind::Interface) {
            return Vec::new();
        }
        let members = self.members(class);
        let asked: HashSet<String> = members
            .iter()
            .filter_map(|m| self.def(m))
            .map(|d| d.name.clone())
            .collect();
        if asked.is_empty() {
            return Vec::new();
        }
        let mut has: HashMap<(String, String), HashSet<String>> = HashMap::new();
        for (path, file) in self.files().filter(|(_, f)| f.family == Family::Go) {
            for def in &file.defs {
                let owner = def.inside.and_then(|i| file.defs.get(i));
                if let Some(owner) =
                    owner.filter(|o| def.kind == Kind::Method && o.kind != Kind::Interface)
                {
                    let key = (folder(path).to_owned(), owner.name.clone());
                    has.entry(key).or_default().insert(def.name.clone());
                }
            }
        }
        let fits = has
            .into_iter()
            .filter(|(_, methods)| asked.is_subset(methods));
        fits.filter_map(|((folder_, name), _)| {
            self.named(&name, Family::Go)
                .into_iter()
                .find(|p| folder(&p.path) == folder_ && self.def(p).is_some_and(|d| d.kind.holds()))
        })
        .collect()
    }

    fn under(&mut self, class: &Place, seen: &mut HashSet<Place>) -> Vec<Branch> {
        let mut out = Vec::new();
        for (place, tie) in self.children(class) {
            if seen.len() > 2000 || !seen.insert(place.clone()) {
                continue;
            }
            let mut branch = self.branch(&place, Some(tie));
            branch.more = self.under(&place, seen);
            out.push(branch);
        }
        out
    }

    /// All the classes below one, near and far.
    pub fn descendants(&mut self, class: &Place) -> Vec<Place> {
        let mut out: Vec<Place> = Vec::new();
        let mut left = vec![class.clone()];
        while let Some(next) = left.pop() {
            for (place, _) in self.children(&next) {
                if place != *class && !out.contains(&place) && out.len() < 2000 {
                    out.push(place.clone());
                    left.push(place);
                }
            }
        }
        out
    }

    /// All the classes above one, near and far.
    pub fn ancestors(&mut self, class: &Place) -> Vec<Place> {
        let mut out: Vec<Place> = Vec::new();
        let mut left = vec![class.clone()];
        while let Some(next) = left.pop() {
            for (_, tie, place) in self.parents(&next) {
                if let Some(place) =
                    place.filter(|p| tie != Tie::Mixin && p != class && !out.contains(p))
                {
                    if out.len() < 200 {
                        out.push(place.clone());
                        left.push(place);
                    }
                }
            }
        }
        out
    }

    fn same_member(&mut self, class: &Place, def: &Def) -> Option<Place> {
        let family = self.file(&class.path)?.family;
        let parts = if family == Family::Php {
            vec![class.clone()]
        } else {
            let full = self.def(class)?.full.clone();
            self.class(
                &format!("={}#{full}", class.path),
                &Here::new(&class.path, family),
            )
        };
        for part in parts {
            for member in self.members(&part) {
                let same = self.def(&member).is_some_and(|d| {
                    !d.told
                        && d.kind == def.kind
                        && !d.private
                        && if family == Family::Php && d.kind == Kind::Method {
                            d.name.eq_ignore_ascii_case(&def.name)
                        } else {
                            d.name == def.name
                        }
                });
                if same {
                    return Some(member);
                }
            }
        }
        None
    }

    /// Who writes something again: the classes below a class, or the members
    /// with the same name in them.
    pub fn again(&mut self, place: &Place) -> Vec<Place> {
        let Some(def) = self.def(place).cloned() else {
            return Vec::new();
        };
        if def.kind.holds() {
            return self.descendants(place);
        }
        let Some(owner) = self
            .owner(place)
            .filter(|_| !def.private && def.name != "__construct")
        else {
            return Vec::new();
        };
        let owner = self.main(owner);
        let below = self.descendants(&owner);
        below
            .iter()
            .filter_map(|c| self.same_member(c, &def))
            .collect()
    }

    /// What something writes again: the classes above a class, or the members
    /// with the same name in them.
    pub fn first(&mut self, place: &Place) -> Vec<Place> {
        let Some(def) = self.def(place).cloned() else {
            return Vec::new();
        };
        if def.kind.holds() {
            return self.ancestors(place);
        }
        let Some(owner) = self
            .owner(place)
            .filter(|_| !def.private && def.name != "__construct")
        else {
            return Vec::new();
        };
        let owner = self.main(owner);
        let mut above = self.ancestors(&owner);
        // A type of Go does not say which interfaces it satisfies.
        if self
            .file(&owner.path)
            .is_some_and(|f| f.family == Family::Go)
        {
            let all: Vec<Place> = self
                .files()
                .filter(|(_, f)| f.family == Family::Go)
                .flat_map(|(p, f)| {
                    f.defs
                        .iter()
                        .enumerate()
                        .filter(|(_, d)| d.kind == Kind::Interface)
                        .map(|(def, _)| Place {
                            path: p.clone(),
                            def,
                        })
                })
                .collect();
            above.extend(
                all.into_iter()
                    .filter(|i| self.satisfies(i).contains(&owner))
                    .collect::<Vec<_>>(),
            );
        }
        above
            .iter()
            .filter_map(|c| self.same_member(c, &def))
            .collect()
    }

    /// The type itself, for a part that is written outside of it.
    fn main(&mut self, place: Place) -> Place {
        let part = self
            .def(&place)
            .filter(|d| d.at.is_empty() && !d.name.is_empty())
            .map(|d| d.full.clone());
        let Some((full, family)) = part.zip(self.file(&place.path).map(|f| f.family)) else {
            return place;
        };
        let here = Here::new(&place.path, family);
        self.class(&full, &here).into_iter().next().unwrap_or(place)
    }

    /// Who writes again what is at a place, or does what it asks.
    pub fn implementations(&mut self, path: &str, line: usize, column: usize) -> Vec<Spot> {
        self.refresh();
        let Some((text, said)) = self.text(path).zip(self.said(path)) else {
            return Vec::new();
        };
        let Some(seen) = at(&said.seen, Lines::new(&text).byte(&text, line, column)).cloned()
        else {
            return Vec::new();
        };
        let Some(place) = self.target(path, &seen).places.first().cloned() else {
            return Vec::new();
        };
        let all = self.again(&place);
        all.iter().filter_map(|p| self.spot_of(p, None)).collect()
    }

    /// Everything a file defines, in order.
    pub fn outline(&mut self, path: &str) -> Vec<Line> {
        self.refresh();
        let Some((text, said)) = self.text(path).zip(self.said(path)) else {
            return Vec::new();
        };
        let lines = Lines::new(&text);
        let mut out = Vec::new();
        for (index, def) in said.defs.iter().enumerate() {
            if def.told || (def.at.is_empty() && !def.name.is_empty()) {
                continue;
            }
            let place = Place {
                path: Arc::from(path),
                def: index,
            };
            let at = if def.at.is_empty() {
                def.whole.start..def.whole.start
            } else {
                def.at.clone()
            };
            let mut spot = self.spot(path, &at, Some((&text, &lines)));
            spot.kind = Some(def.kind);
            spot.name.clone_from(&def.name);
            let depth = said
                .defs
                .iter()
                .enumerate()
                .filter(|(i, d)| {
                    *i != index
                        && !d.at.is_empty()
                        && (d.kind.holds()
                            || matches!(d.kind, Kind::Module | Kind::Function | Kind::Method))
                        && d.whole.start <= def.whole.start
                        && def.whole.end <= d.whole.end
                        && d.whole != def.whole
                })
                .count()
                + usize::from(
                    def.inside
                        .and_then(|i| said.defs.get(i))
                        .is_some_and(|d| d.at.is_empty()),
                );
            spot.inside = def
                .inside
                .and_then(|i| said.defs.get(i))
                .map(|d| d.name.clone())
                .unwrap_or_default();
            let known = self.def(&place).is_some_and(|d| d.name == def.name);
            out.push(Line {
                says: def.says.clone(),
                depth,
                end: lines.place(&text, def.whole.end).0,
                below: if known { self.again(&place).len() } else { 0 },
                above: known && !def.kind.holds() && !self.first(&place).is_empty(),
                spot,
            });
        }
        out.sort_by_key(|l| (l.spot.line, l.spot.column));
        out
    }

    /// What in the site has a name like `query`, the nearest first.
    pub fn symbols(&mut self, query: &str, most: usize) -> Vec<Spot> {
        self.refresh();
        let wanted = query.rsplit(['\\', '/', ':', '.']).next().unwrap_or(query);
        let mut all: Vec<(i32, Place)> = Vec::new();
        for (path, file) in self.files().filter(|(_, f)| f.ours) {
            for (def, each) in file.defs.iter().enumerate() {
                if each.at.is_empty() || each.told {
                    continue;
                }
                if let Some(score) = like(wanted, &each.name) {
                    let kind = match each.kind {
                        k if k.holds() => 6,
                        Kind::Function | Kind::Method => 3,
                        _ => 0,
                    };
                    all.push((
                        score + kind,
                        Place {
                            path: path.clone(),
                            def,
                        },
                    ));
                }
            }
        }
        all.sort_by(|a, b| {
            b.0.cmp(&a.0)
                .then_with(|| a.1.path.cmp(&b.1.path))
                .then(a.1.def.cmp(&b.1.def))
        });
        all.truncate(most);
        all.iter()
            .filter_map(|(_, p)| self.spot_of(p, None))
            .collect()
    }
}

/// How much a name is like what was typed. None: not at all.
pub fn like(wanted: &str, name: &str) -> Option<i32> {
    if wanted.is_empty() {
        return Some(0);
    }
    let (low, want) = (name.to_lowercase(), wanted.to_lowercase());
    let size = i32::try_from(name.len()).unwrap_or(99);
    if name == wanted {
        return Some(200);
    }
    if low == want {
        return Some(190);
    }
    if low.starts_with(&want) {
        return Some(150 - size);
    }
    if low.contains(&want) {
        return Some(100 - size);
    }
    // `OC` is `OrderController`, and `ordcon` too.
    let mut score = 60;
    let mut letters = name.char_indices().peekable();
    let mut before: Option<usize> = None;
    for w in want.chars() {
        loop {
            let (at, c) = letters.next()?;
            if c.to_lowercase().next() == Some(w) {
                let next = before.is_some_and(|b| b + 1 == at);
                let begins = at == 0 || c.is_uppercase();
                score += i32::from(next) * 3 + i32::from(begins) * 6;
                before = Some(at);
                break;
            }
            score -= 1;
        }
    }
    Some(score - size / 2)
}

/// Whether a view gives a value to a variable itself.
fn assigned(text: &str, name: &str) -> bool {
    [
        format!("${name} ="),
        format!("as ${name}"),
        format!("=> ${name}"),
    ]
    .iter()
    .any(|w| text.contains(w.as_str()))
}

fn is_import(line: &str, family: Family) -> bool {
    let line = line.trim_start();
    match family {
        Family::Js => {
            line.starts_with("import ") || (line.starts_with("export ") && line.contains(" from "))
        }
        Family::Rust => line.starts_with("use ") || line.starts_with("pub use "),
        Family::Python => line.starts_with("import ") || line.starts_with("from "),
        _ => line.starts_with("import "),
    }
}

/// The name of the smallest definition around a byte.
fn within(defs: &[Def], byte: usize) -> String {
    let around = defs
        .iter()
        .filter(|d| d.whole.contains(&byte) && !d.at.contains(&byte) && !d.name.is_empty());
    let Some(near) = around
        .clone()
        .filter(|d| !d.told)
        .min_by_key(|d| d.whole.len())
    else {
        return String::new();
    };
    match near
        .inside
        .and_then(|i| defs.get(i))
        .filter(|o| !o.name.is_empty())
    {
        Some(owner) => format!("{}::{}", owner.name, near.name),
        None => near.name.clone(),
    }
}
