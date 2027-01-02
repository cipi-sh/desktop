//! What is done to a whole class of PHP: another namespace, the methods it is
//! missing, what it brings in.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use super::{between, good_name, Move, No, Piece, Pieces, Plan};
use crate::ask::at;
use crate::lang::Family;
use crate::model::{Kind, What};
use crate::php::imports::{Clause, Imports};
use crate::php::names::{built_in, join, short, space};
use crate::project::{Place, Project};
use crate::text::{cut, indent, words, Lines};

/// A clause of a `{ … }`, with the comma that is its own.
fn with_comma(text: &str, clause: &Clause) -> Range<usize> {
    let rest = cut(text, clause.at.end..clause.whole.end);
    let after = rest.len() - rest.trim_start().len();
    if rest.trim_start().starts_with(',') {
        let more = cut(rest, after + 1..rest.len());
        return clause.at.start..clause.at.end + after + 1 + (more.len() - more.trim_start().len());
    }
    let before = cut(text, clause.whole.start..clause.at.start).trim_end();
    let from = clause.whole.start
        + before
            .strip_suffix(',')
            .map_or(clause.at.start - clause.whole.start, str::len);
    from..clause.at.end
}

impl Project {
    /// The class at a place: the one that is named, or the one around it.
    fn class_at(&mut self, path: &str, byte: usize) -> Option<Place> {
        let said = self.said(path)?;
        let named = at(&said.seen, byte)
            .cloned()
            .and_then(|s| self.target(path, &s).places.first().cloned());
        named
            .filter(|p| self.def(p).is_some_and(|d| d.kind.holds()))
            .or_else(|| self.class_around(path, byte))
    }

    fn class_around(&mut self, path: &str, byte: usize) -> Option<Place> {
        let defs = &self.file(path)?.defs;
        let all = defs
            .iter()
            .enumerate()
            .filter(|(_, d)| d.kind.holds() && !d.at.is_empty());
        let (def, _) = all
            .filter(|(_, d)| d.whole.contains(&byte))
            .min_by_key(|(_, d)| d.whole.len())?;
        Some(Place {
            path: path.into(),
            def,
        })
    }

    pub(super) fn move_class(&mut self, path: &str, byte: usize, to: &str) -> Result<Plan, No> {
        let to = to.trim_matches('\\');
        let place = self.class_at(path, byte).ok_or("There is no class here.")?;
        let def = self.def(&place).cloned().ok_or("There is no class here.")?;
        if self.file(&place.path).is_none_or(|f| !f.ours) {
            return Err("It is of a package: it would come back at the next update.".into());
        }
        for part in to.split('\\') {
            good_name(part, Family::Php, None)
                .map_err(|_| format!("“{to}” cannot be a namespace."))?;
        }
        let old = space(&def.full).to_owned();
        if old == to {
            return Err("It is there already.".into());
        }
        let new = join(to, &def.name);
        if !self.php(&new, Kind::holds).is_empty() {
            return Err(format!("There is a {new} already."));
        }
        let text = self
            .text(&place.path)
            .ok_or("The file is not there any more.")?;
        let others = self
            .file(&place.path)
            .map_or(0, |f| f.defs.iter().filter(|d| !d.full.is_empty()).count());
        if others > 1 {
            return Err(
                "Its file has something else in it. Give it a file of its own first.".into(),
            );
        }
        let imports = Imports::read(&text);
        let at = words(&text, &old).find(|n| {
            text.get(..*n)
                .is_some_and(|t| t.trim_end().ends_with("namespace"))
        });
        let Some(at) = at.filter(|_| !old.is_empty()) else {
            return Err("Its file has no namespace.".into());
        };

        let mut plan = Plan::new(format!("Move {} to {to}", def.name));
        let mut pieces = Pieces::default();
        pieces.put(&place.path, at..at + old.len(), to, true);
        let mut covered: HashMap<String, Vec<Range<usize>>> = HashMap::new();
        covered
            .entry(place.path.to_string())
            .or_default()
            .push(at..at + old.len());
        // What it has beside it has to be brought in now.
        let said = self
            .said(&place.path)
            .ok_or("The file is not there any more.")?;
        let mut beside: Vec<String> = Vec::new();
        for seen in &said.seen {
            let What::Class(full) = &seen.what else {
                continue;
            };
            let plain = !cut(&text, seen.whole.clone()).contains('\\')
                && !matches!(seen.name.as_str(), "self" | "static" | "parent");
            let here = plain
                && space(full).eq_ignore_ascii_case(&old)
                && !full.eq_ignore_ascii_case(&def.full);
            if here
                && !imports
                    .all
                    .iter()
                    .any(|c| c.alias.eq_ignore_ascii_case(&seen.name))
                && !beside.contains(full)
                && !self.php(full, Kind::holds).is_empty()
            {
                beside.push(full.clone());
            }
        }
        // From where it will be: what was beside it is not any more.
        let moved = format!(
            "{}{to}{}",
            cut(&text, 0..at),
            cut(&text, at + old.len()..text.len())
        );
        if let Some(mut piece) = brought(&moved, &beside) {
            piece.at = (piece.at.start + old.len()).saturating_sub(to.len())
                ..(piece.at.end + old.len()).saturating_sub(to.len());
            pieces
                .0
                .entry(place.path.to_string())
                .or_default()
                .push(piece);
        }

        let seen = said
            .seen
            .iter()
            .find(|s| matches!(s.what, What::Def(i) if i == place.def))
            .cloned()
            .ok_or("There is no class here.")?;
        let target = self.target(&place.path, &seen);
        let uses = self.uses_of(&place.path, &seen, &target);
        for (file, text, ranges) in self.ranges(&uses) {
            if file == place.path.as_ref() {
                continue;
            }
            let Some(said) = self.said(&file) else {
                continue;
            };
            let imports = Imports::read(&text);
            let clause = imports
                .all
                .iter()
                .find(|c| c.full.eq_ignore_ascii_case(&def.full));
            let mut needs = false;
            for (range, _) in ranges {
                let Some(seen) = said.seen.iter().find(|s| s.at == range) else {
                    continue;
                };
                if matches!(seen.what, What::Import(..)) {
                    continue;
                }
                let written = cut(&text, seen.whole.clone());
                covered
                    .entry(file.clone())
                    .or_default()
                    .push(seen.whole.clone());
                if let Some(rest) = written.strip_prefix('\\') {
                    if rest.eq_ignore_ascii_case(&def.full) {
                        pieces.put(&file, seen.whole.clone(), format!("\\{new}"), true);
                    }
                } else if written.contains('\\') {
                    pieces.put(&file, seen.whole.clone(), format!("\\{new}"), true);
                } else if clause.is_none() {
                    needs = true;
                }
            }
            let same = imports.space.eq_ignore_ascii_case(to);
            if let Some(clause) = clause {
                covered
                    .entry(file.clone())
                    .or_default()
                    .push(clause.at.clone());
                if clause.group {
                    pieces.put(&file, with_comma(&text, clause), "", true);
                    let alias = if clause.renamed {
                        format!(" as {}", clause.alias)
                    } else {
                        String::new()
                    };
                    pieces.put(
                        &file,
                        clause.whole.end..clause.whole.end,
                        format!("\nuse {new}{alias};"),
                        true,
                    );
                } else {
                    let alias = if clause.renamed {
                        format!(" as {}", clause.alias)
                    } else {
                        String::new()
                    };
                    pieces.put(&file, clause.at.clone(), format!("{new}{alias}"), true);
                }
            } else if needs && !same {
                if let Some(piece) = brought(&text, std::slice::from_ref(&new)) {
                    pieces.0.entry(file.clone()).or_default().push(piece);
                }
            }
        }
        self.in_texts(&def.full, &new, &covered, &mut pieces);
        match self.composer.path_of(&new) {
            Some(goes) if goes != place.path.as_ref() => {
                if self.root.join(&goes).exists() {
                    return Err(format!("There is a {goes} already."));
                }
                plan.moves.push(Move {
                    from: place.path.to_string(),
                    to: goes,
                });
            }
            Some(_) => {}
            None => plan.notes.push(format!(
                "composer.json does not say where {to} is, so the file stays where it is."
            )),
        }
        pieces.plan(self, &mut plan);
        Ok(plan)
    }

    // ── Imports ─────────────────────────────────────────────────────────

    /// The classes a name that is not known could be.
    pub(super) fn import_choices(&mut self, full: &str) -> Vec<String> {
        let name = short(full).to_lowercase();
        let mut out: Vec<(u8, String)> = Vec::new();
        for entry in self
            .files()
            .map(|(_, f)| f)
            .filter(|f| f.family == Family::Php)
        {
            let found = entry
                .defs
                .iter()
                .filter(|d| d.kind.holds() && !d.at.is_empty() && d.name.to_lowercase() == name);
            out.extend(found.map(|d| (u8::from(!entry.ours), d.full.clone())));
        }
        for class in self
            .packages()
            .iter()
            .filter(|c| short(c).to_lowercase() == name)
        {
            let usual = class.starts_with("Illuminate\\Support\\Facades\\")
                || class.starts_with("Illuminate\\Http\\")
                || class.starts_with("Illuminate\\Database\\Eloquent\\");
            out.push((if usual { 2 } else { 3 }, class.clone()));
        }
        if let Some(own) = crate::php::known::CLASSES
            .iter()
            .find(|c| c.to_lowercase() == name)
        {
            out.push((1, (*own).to_owned()));
        }
        out.sort();
        let mut known = HashSet::new();
        out.retain(|(_, c)| known.insert(c.to_lowercase()));
        out.into_iter().map(|(_, c)| c).collect()
    }

    pub(super) fn import(
        &mut self,
        path: &str,
        text: &str,
        range: &Range<usize>,
        full: &str,
    ) -> Plan {
        let mut plan = Plan::new(format!("Import {full}"));
        let imports = Imports::read(text);
        let (name, put) = imports.name(text, full, |_| true);
        let mut pieces: Vec<Piece> = put
            .into_iter()
            .map(|(at, text)| Piece {
                at: at..at,
                text,
                sure: true,
            })
            .collect();
        let seen = self
            .said(path)
            .and_then(|s| at(&s.seen, range.start).cloned());
        if let Some(seen) = seen.filter(|s| cut(text, s.whole.clone()) != name) {
            pieces.push(Piece {
                at: seen.whole,
                text: name,
                sure: true,
            });
        }
        plan.change(path, text, pieces);
        plan
    }

    // ── What is missing ─────────────────────────────────────────────────

    /// The methods a class has to have and does not.
    fn lacking(&mut self, class: &Place) -> Vec<Place> {
        let Some(def) = self
            .def(class)
            .cloned()
            .filter(|d| matches!(d.kind, Kind::Class | Kind::Enum) && !d.open)
        else {
            return Vec::new();
        };
        let here = crate::solve::Here::new(&class.path, Family::Php);
        let of = crate::model::Ty::class(def.full);
        let mut has: HashSet<String> = HashSet::new();
        let mut asked: Vec<(String, Place)> = Vec::new();
        for (place, _) in self.every(&of, &here) {
            let Some(d) = self.def(&place).filter(|d| d.kind == Kind::Method) else {
                continue;
            };
            let promised = self
                .owner(&place)
                .and_then(|o| self.def(&o))
                .is_some_and(|o| o.kind == Kind::Interface);
            if d.told {
                continue;
            }
            if d.open || promised {
                asked.push((d.name.to_lowercase(), place.clone()));
            } else {
                has.insert(d.name.to_lowercase());
            }
        }
        // The nearest one is what is asked; somebody above may have done it.
        asked.retain(|(name, _)| !has.contains(name));
        let mut done = Vec::new();
        for (name, place) in asked {
            let written = self.ancestors(class).into_iter().any(|a| {
                let open = self.def(&a).is_some_and(|d| d.kind == Kind::Interface);
                !open
                    && self.members(&a).iter().any(|m| {
                        self.def(m).is_some_and(|d| {
                            d.kind == Kind::Method
                                && !d.open
                                && !d.told
                                && d.name.to_lowercase() == name
                        })
                    })
            });
            if !written {
                done.push(place);
            }
        }
        done
    }

    /// The class around a place, and how many methods it is missing.
    pub(super) fn missing(&mut self, path: &str, byte: usize) -> Option<(String, usize)> {
        let class = self.class_around(path, byte)?;
        let count = self.lacking(&class).len();
        (count > 0).then(|| {
            (
                self.def(&class).map(|d| d.name.clone()).unwrap_or_default(),
                count,
            )
        })
    }

    pub(super) fn implement(&mut self, path: &str, text: &str, byte: usize) -> Result<Plan, No> {
        let class = self
            .class_around(path, byte)
            .ok_or("There is no class here.")?;
        let def = self.def(&class).cloned().ok_or("There is no class here.")?;
        let missing = self.lacking(&class);
        if missing.is_empty() {
            return Err(format!("{} has all it has to have.", def.name));
        }
        let mut plan = Plan::new(format!("Write what {} is missing", def.name));
        let mut needs: Vec<String> = Vec::new();
        let imports = Imports::read(text);
        let lines = Lines::new(text);
        let space_ = format!(
            "{}    ",
            indent(lines.line(text, lines.place(text, def.whole.start).0))
        );
        let mut out = String::new();
        for place in missing {
            let Some((said, other)) = self.def(&place).cloned().zip(self.text(&place.path)) else {
                continue;
            };
            let theirs = Imports::read(&other);
            // Its first line, with the names this file has for its types.
            let mut line = String::new();
            let mut left = cut(&other, said.whole.clone())
                .trim_end()
                .trim_end_matches(';')
                .trim_end();
            left = left.trim_start_matches("abstract ");
            let left = left.replacen("abstract ", "", 1);
            let mut word = String::new();
            for c in left.chars().chain([' ']) {
                if c.is_alphanumeric() || matches!(c, '_' | '\\' | '$') {
                    word.push(c);
                    continue;
                }
                line.push_str(&self.in_place(&word, &theirs, &imports, text, &mut needs));
                word.clear();
                line.push(c);
            }
            let line = line.trim_end();
            let open = if line.starts_with("public")
                || line.starts_with("protected")
                || line.starts_with("static")
            {
                ""
            } else {
                "public "
            };
            out.push_str(&format!(
                "\n{space_}{open}{}\n{space_}{{\n{space_}    //\n{space_}}}\n",
                line.replace('\n', &format!("\n{space_}"))
                    .replace(&format!("\n{space_}{space_}"), &format!("\n{space_}"))
            ));
        }
        let end = def.whole.end.saturating_sub(1);
        // Before the last bracket, on a line of its own.
        let before = cut(text, 0..end).trim_end();
        let empty = before.ends_with('{');
        let out = if empty {
            out.trim_start_matches('\n').to_owned()
        } else {
            out
        };
        let close = indent(lines.line(text, lines.place(text, def.whole.start).0)).to_owned();
        let mut pieces = vec![Piece {
            at: before.len()..end,
            text: format!("\n{}{close}", if empty { out } else { out.clone() }),
            sure: true,
        }];
        pieces.extend(brought(text, &needs));
        plan.change(path, text, pieces);
        plan.cursor = Some((path.to_owned(), before.len()));
        Ok(plan)
    }

    /// A word of another file, as this one has to write it.
    fn in_place(
        &mut self,
        word: &str,
        theirs: &Imports,
        ours: &Imports,
        text: &str,
        needs: &mut Vec<String>,
    ) -> String {
        let class = word
            .trim_start_matches('\\')
            .starts_with(char::is_uppercase)
            && !built_in(word);
        if !class {
            return word.to_owned();
        }
        let full = if let Some(full) = word.strip_prefix('\\') {
            full.to_owned()
        } else if let Some(clause) = theirs
            .all
            .iter()
            .find(|c| c.alias.eq_ignore_ascii_case(word))
        {
            clause.full.clone()
        } else {
            join(&theirs.space, word)
        };
        if self.php(&full, Kind::holds).is_empty()
            && !word.starts_with('\\')
            && !full.contains('\\')
        {
            return word.to_owned();
        }
        let taken = needs
            .iter()
            .any(|n| short(n).eq_ignore_ascii_case(short(&full)) && !n.eq_ignore_ascii_case(&full));
        let (name, put) = ours.name(text, &full, |_| !taken);
        if put.is_some() && !needs.contains(&full) {
            needs.push(full);
        }
        name
    }
}

/// The piece that brings some classes in, all together.
fn brought(text: &str, classes: &[String]) -> Option<Piece> {
    let mut after = text.to_owned();
    for class in classes {
        if let (_, Some((at, what))) = Imports::read(&after).name(&after, class, |_| true) {
            after.insert_str(at, &what);
        }
    }
    between(text, &after)
}
