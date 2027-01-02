//! Another name, everywhere.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use super::{good_name, No, Pieces, Plan};
use crate::ask::{at, Target, Uses};
use crate::file::Said;
use crate::lang::{Family, Lang};
use crate::laravel::called;
use crate::model::{Def, Kind, Seen, Text, What};
use crate::other::vue;
use crate::php::imports::Imports;
use crate::php::names::{join, space};
use crate::project::{Place, Project};
use crate::text::{cut, words, Lines};
use crate::tree::{children, parse};

/// The names that are a key and a value at once in JavaScript: `{ order }`.
fn short_keys(lang: Lang, text: &str) -> HashSet<usize> {
    let code = if lang == Lang::Vue {
        vue::read(text).0
    } else {
        text.to_owned()
    };
    let mut out = HashSet::new();
    let Some(tree) = parse(&lang.grammar(), &code) else {
        return out;
    };
    let mut left = vec![tree.root_node()];
    while let Some(node) = left.pop() {
        if node.kind().starts_with("shorthand_property_identifier") {
            out.insert(node.start_byte());
        }
        left.extend(children(node));
    }
    out
}

/// Where the name begins: what a variable of PHP begins with is not in it.
fn bare(text: &str, range: Range<usize>) -> Range<usize> {
    let dollar = usize::from(cut(text, range.clone()).starts_with('$') && range.len() > 1);
    range.start + dollar..range.end
}

/// A file, its text, and where it has what is looked for: a piece that is
/// sure, or only has the same name.
pub(super) type Found = (String, String, Vec<(Range<usize>, bool)>);

impl Project {
    /// Where the uses are, in bytes: by file.
    pub(super) fn ranges(&self, uses: &Uses) -> Vec<Found> {
        let mut out: Vec<Found> = Vec::new();
        let mut known: HashMap<String, (usize, Lines)> = HashMap::new();
        for one in &uses.uses {
            let path = &one.spot.path;
            if !known.contains_key(path) {
                let Some(text) = self.text(path) else {
                    continue;
                };
                known.insert(path.clone(), (out.len(), Lines::new(&text)));
                out.push((path.clone(), text, Vec::new()));
            }
            let Some((index, lines)) = known.get(path) else {
                continue;
            };
            let Some((_, text, ranges)) = out.get_mut(*index) else {
                continue;
            };
            let from = lines.byte(text, one.spot.line, one.spot.column);
            let to = lines.byte(text, one.spot.line, one.spot.column + one.spot.length);
            ranges.push((from..to, one.sure));
        }
        out
    }

    pub(super) fn rename(&mut self, path: &str, byte: usize, to: &str) -> Result<Plan, No> {
        let text = self.text(path).ok_or("The file is not there any more.")?;
        let said = self.said(path).ok_or("The file is not there any more.")?;
        let mut seen = at(&said.seen, byte)
            .cloned()
            .ok_or("There is no name here.")?;
        let lang = Lang::of(path).ok_or("There is no name here.")?;
        let mut target = self.target(path, &seen);
        let name = seen.name.trim_start_matches('$').to_owned();
        let to = if lang.family() == Family::Php {
            to.trim_start_matches('$')
        } else {
            to
        };
        if let Some(scope) = target.variable.clone() {
            // A parameter that is a property too: both are one.
            let both = said.defs.iter().position(|d| {
                d.kind == Kind::Property && d.name == name && scope.contains(&d.at.start)
            });
            let Some(def) = both else {
                return self.rename_variable(path, &text, lang, &said, &seen, &target, &name, to);
            };
            let whole = said.defs.get(def).map_or(0..0, |d| d.at.clone());
            seen = Seen {
                at: whole.clone(),
                whole,
                name: name.clone(),
                what: What::Def(def),
            };
            target = self.target(path, &seen);
        }
        if target.files.len() == 1 && target.places.is_empty() {
            return self.rename_view(path, &seen, &target, to);
        }
        self.rename_def(path, &seen, &target, to)
    }

    #[allow(clippy::too_many_arguments)]
    fn rename_variable(
        &mut self,
        path: &str,
        text: &str,
        lang: Lang,
        said: &Said,
        seen: &Seen,
        target: &Target,
        name: &str,
        to: &str,
    ) -> Result<Plan, No> {
        good_name(to, lang.family(), Some(Kind::Variable))?;
        if name == "this" {
            return Err("$this is a word of the language.".into());
        }
        let taken = said
            .seen
            .iter()
            .any(|s| s.what == seen.what && s.name.trim_start_matches('$') == to);
        if taken {
            return Err(format!("There is a {to} here already."));
        }
        let mut plan = Plan::new(format!("Rename {name} to {to}"));
        let keys = if lang.family() == Family::Js {
            short_keys(lang, text)
        } else {
            HashSet::new()
        };
        let uses = self.uses_of(path, seen, target);
        let mut pieces = Pieces::default();
        for (file, text, ranges) in self.ranges(&uses) {
            for (range, sure) in ranges {
                let range = bare(&text, range);
                let now = if keys.contains(&range.start) {
                    format!("{name}: {to}")
                } else {
                    to.to_owned()
                };
                pieces.put(&file, range, now, sure);
            }
        }
        if let Some(scope) = &target.variable {
            let inside = cut(text, scope.clone());
            if inside.contains("compact(")
                && [format!("'{name}'"), format!("\"{name}\"")]
                    .iter()
                    .any(|q| inside.contains(q.as_str()))
            {
                plan.notes.push(format!("compact() asks for “{name}” with a text, which stays as it is. Look at it, and at the view it is for."));
            }
        }
        if lang == Lang::Blade && self.given(path, name).is_some() {
            plan.notes.push(format!(
                "Who shows this view gives it {name}: change it there too."
            ));
        }
        pieces.plan(self, &mut plan);
        Ok(plan)
    }

    fn rename_view(
        &mut self,
        path: &str,
        seen: &Seen,
        target: &Target,
        to: &str,
    ) -> Result<Plan, No> {
        let file = target.files.first().cloned().unwrap_or_default();
        let (Some(old), true) = (crate::laravel::view_of(&file), file.ends_with(".blade.php"))
        else {
            return Err("Only views can be renamed from here.".into());
        };
        let good = !to.is_empty()
            && !to.contains("..")
            && !to.starts_with('.')
            && !to.ends_with('.')
            && to
                .chars()
                .all(|c| c.is_alphanumeric() || matches!(c, '.' | '-' | '_'));
        if !good {
            return Err(format!("“{to}” cannot be the name of a view."));
        }
        let component = matches!(seen.what, What::Text(Text::Component));
        let new = if component {
            format!("components.{to}")
        } else {
            to.to_owned()
        };
        let goes = format!("resources/views/{}.blade.php", new.replace('.', "/"));
        if self.root.join(&goes).exists() {
            return Err(format!("There is a {goes} already."));
        }
        let mut plan = Plan::new(format!("Rename the view {old} to {new}"));
        let uses = self.uses_of(path, seen, target);
        let mut pieces = Pieces::default();
        let tag = new.strip_prefix("components.");
        for (file, text, ranges) in self.ranges(&uses) {
            for (range, sure) in ranges {
                let now = cut(&text, range.clone());
                if now == old {
                    pieces.put(&file, range, new.clone(), sure);
                } else if old
                    .strip_prefix("components.")
                    .is_some_and(|t| t.trim_end_matches(".index") == now)
                {
                    match tag {
                        Some(tag) => pieces.put(&file, range, tag, sure),
                        None => {
                            return Err(
                                "It is used as a component: its name begins with “components.”."
                                    .into(),
                            )
                        }
                    }
                }
            }
        }
        pieces.plan(self, &mut plan);
        plan.moves.push(super::Move {
            from: file,
            to: goes,
        });
        Ok(plan)
    }

    /// Everything that is the same thing, and has to keep the same name.
    fn together(&mut self, places: &[Place]) -> Vec<Place> {
        let mut out: Vec<Place> = places.to_vec();
        for place in places {
            if self.def(place).is_none_or(|d| d.inside.is_none()) {
                continue;
            }
            for root in self.first(place) {
                out.extend(self.again(&root));
                out.push(root);
            }
            out.extend(self.again(place));
        }
        let mut known = HashSet::new();
        out.retain(|p| known.insert(p.clone()));
        out
    }

    /// Whether something else has the name already.
    fn free(&mut self, place: &Place, def: &Def, to: &str) -> Result<(), No> {
        let family = self.file(&place.path).map_or(Family::Php, |f| f.family);
        if let Some(owner) = self.owner(place) {
            let same = |d: &Def| {
                d.kind == def.kind
                    && !d.told
                    && if family == Family::Php && def.kind == Kind::Method {
                        d.name.eq_ignore_ascii_case(to)
                    } else {
                        d.name == to
                    }
            };
            let taken = self
                .members(&owner)
                .iter()
                .any(|m| m != place && self.def(m).is_some_and(same));
            if taken {
                let class = self.def(&owner).map(|d| d.name.clone()).unwrap_or_default();
                return Err(format!("{class} has a {to} already."));
            }
            return Ok(());
        }
        let taken = if family == Family::Php {
            let full = join(space(&def.full), to);
            let found = if def.kind.holds() {
                self.php(&full, Kind::holds)
            } else {
                self.php(&full, |k| !k.holds())
            };
            found.iter().any(|p| p != place)
        } else {
            self.file(&place.path)
                .is_some_and(|f| f.defs.iter().any(|d| d.inside.is_none() && d.name == to))
        };
        if taken {
            return Err(format!("There is a {to} already."));
        }
        Ok(())
    }

    fn rename_def(
        &mut self,
        path: &str,
        seen: &Seen,
        target: &Target,
        to: &str,
    ) -> Result<Plan, No> {
        if target.nothing_found() {
            return Err(match (&target.manual, &target.package) {
                (Some(_), _) => format!("{} is a part of PHP.", seen.name),
                (_, Some(package)) => format!("It is of {package}, which is not part of the site."),
                _ => "Nobody says what this is, so it is not known where else it is.".into(),
            });
        }
        let Some((place, def)) = target
            .places
            .first()
            .and_then(|p| Some((p.clone(), self.def(p)?.clone())))
        else {
            return Err("This is a text: search for it, and replace it.".into());
        };
        if !target.sure {
            return Err(
                "More than one thing could be this one. Rename it from where it is written.".into(),
            );
        }
        let family = self.file(&place.path).map_or(Family::Php, |f| f.family);
        good_name(to, family, Some(def.kind))?;
        if def.name == to {
            return Err("It has this name already.".into());
        }
        if family == Family::Php && def.kind == Kind::Method && def.name.starts_with("__") {
            return Err(format!("PHP calls {} by this name.", def.name));
        }
        let all = self.together(&target.places);
        if let Some(theirs) = all
            .iter()
            .find(|p| self.file(&p.path).is_some_and(|f| !f.ours))
        {
            let owner = self
                .owner(theirs)
                .and_then(|o| self.def(&o).map(|d| d.full.clone()))
                .unwrap_or_else(|| theirs.path.to_string());
            return Err(format!("{} is asked by {owner}, which is of a package: with another name nobody would call it.", def.name));
        }
        let other = called(&def.name).filter(|_| family == Family::Php && def.kind == Kind::Method);
        let other_to = called(to);
        if other.is_some() && other_to.is_none() {
            let like = if def.name.starts_with("scope") {
                "begins with “scope”"
            } else {
                "begins with “get” and ends with “Attribute”"
            };
            return Err(format!(
                "Laravel finds it by its name: the new one {like} too."
            ));
        }
        for one in &all {
            self.free(one, &def, to)?;
        }

        let mut plan = Plan::new(format!("Rename {} to {to}", def.name));
        let uses = self.uses_of(path, seen, target);
        let mut pieces = Pieces::default();
        let mut covered: HashMap<String, Vec<Range<usize>>> = HashMap::new();
        let loose = family == Family::Php
            && (def.kind.holds() || matches!(def.kind, Kind::Method | Kind::Function));
        for (file, text, ranges) in self.ranges(&uses) {
            let keys = match Lang::of(&file) {
                Some(lang) if family == Family::Js => short_keys(lang, &text),
                _ => HashSet::new(),
            };
            for (range, sure) in ranges {
                let range = bare(&text, range);
                let now = cut(&text, range.clone());
                let same = now == def.name || (loose && now.eq_ignore_ascii_case(&def.name));
                let put = if same && keys.contains(&range.start) {
                    if def.inside.is_some() {
                        format!("{to}: {now}")
                    } else {
                        format!("{now}: {to}")
                    }
                } else if same {
                    to.to_owned()
                } else if other.as_deref() == Some(now) {
                    other_to.clone().unwrap_or_default()
                } else {
                    continue;
                };
                covered.entry(file.clone()).or_default().push(range.clone());
                pieces.put(&file, range, put, sure);
            }
            let taken = def.kind.holds()
                && family == Family::Php
                && Imports::read(&text).all.iter().any(|c| {
                    c.alias.eq_ignore_ascii_case(to) && !c.full.eq_ignore_ascii_case(&def.full)
                });
            if taken {
                plan.notes
                    .push(format!("{file} brings in another {to}: look at it after."));
            }
        }
        if def.kind == Kind::Property && family == Family::Php {
            self.with_parameter(&all, &def, to, &mut pieces);
        }
        if def.kind.holds() && family == Family::Php {
            self.in_texts(
                &def.full,
                &join(space(&def.full), to),
                &covered,
                &mut pieces,
            );
            // Its file has its name.
            if self
                .composer
                .name_of(&place.path)
                .is_some_and(|n| n.eq_ignore_ascii_case(&def.full))
            {
                let goes = format!(
                    "{}{to}.php",
                    place
                        .path
                        .rsplit_once('/')
                        .map_or_else(String::new, |(f, _)| format!("{f}/"))
                );
                if self.root.join(&goes).exists() && !goes.eq_ignore_ascii_case(&place.path) {
                    return Err(format!("There is a {goes} already."));
                }
                plan.moves.push(super::Move {
                    from: place.path.to_string(),
                    to: goes,
                });
            }
        } else if family == Family::Java
            && def.kind.holds()
            && place.path.ends_with(&format!("/{}.java", def.name))
        {
            let goes = place
                .path
                .replace(&format!("/{}.java", def.name), &format!("/{to}.java"));
            plan.moves.push(super::Move {
                from: place.path.to_string(),
                to: goes,
            });
        }
        if uses.uses.iter().any(|u| !u.sure) {
            plan.notes.push("The ones without a tick have the same name, and nobody says what they are asked to.".into());
        }
        pieces.plan(self, &mut plan);
        Ok(plan)
    }

    /// A property that is written as a parameter is a variable too, in that
    /// function.
    fn with_parameter(&mut self, all: &[Place], def: &Def, to: &str, pieces: &mut Pieces) {
        for place in all {
            let Some(said) = self.said(&place.path) else {
                continue;
            };
            let Some(own) = self.def(place).map(|d| d.at.clone()) else {
                continue;
            };
            let inside = said
                .defs
                .iter()
                .find(|d| d.kind == Kind::Method && d.whole.contains(&own.start))
                .map(|d| d.whole.clone());
            let Some(inside) = inside else { continue };
            let Some(text) = self.text(&place.path) else {
                continue;
            };
            for each in said
                .seen
                .iter()
                .filter(|s| matches!(s.what, What::Variable(_)) && inside.contains(&s.at.start))
            {
                if each.name.trim_start_matches('$') == def.name {
                    pieces.put(&place.path, bare(&text, each.at.clone()), to, true);
                }
            }
        }
    }

    /// The full name of a class in texts and comments: nobody is sure of
    /// those.
    pub(super) fn in_texts(
        &self,
        old: &str,
        new: &str,
        covered: &HashMap<String, Vec<Range<usize>>>,
        pieces: &mut Pieces,
    ) {
        for (path, _) in self
            .files()
            .filter(|(_, f)| f.ours && f.family == Family::Php)
        {
            let Some(text) = self.text(path) else {
                continue;
            };
            for (old, new) in [
                (old.to_owned(), new.to_owned()),
                (old.replace('\\', "\\\\"), new.replace('\\', "\\\\")),
            ] {
                if !old.contains('\\') {
                    continue;
                }
                for at in words(&text, &old) {
                    let range = at..at + old.len();
                    let known = covered.get(path.as_ref()).is_some_and(|all| {
                        all.iter()
                            .any(|r| r.start < range.end && range.start < r.end)
                    });
                    let more = cut(&text, range.end..range.end + 1) == "\\";
                    if !known && !more {
                        pieces.put(path, range, new.clone(), false);
                    }
                }
            }
        }
    }
}
