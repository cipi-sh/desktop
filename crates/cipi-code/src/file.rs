//! One file, whatever it is written in.

use crate::lang::{Family, Lang};
use crate::model::{Def, Given, Role, Seen, What};
use crate::other::{self, vue};
use crate::php::{self, blade};
use crate::tree::parse;

/// More than this is not written by hand.
const MOST: usize = 1_500_000;

/// What a file says.
#[derive(Debug, Clone, Default)]
pub struct Said {
    /// What it defines.
    pub defs: Vec<Def>,
    /// What it mentions, in order.
    pub seen: Vec<Seen>,
    /// What it gives to views.
    pub given: Vec<Given>,
}

/// Whether a text is worth reading: what tools write in one line is not.
fn by_hand(lang: Lang, text: &str) -> bool {
    text.len() < MOST
        && (lang.family() != Family::Js || text.len() < 20_000 || {
            let lines = memchr::memchr_iter(b'\n', text.as_bytes()).count() + 1;
            text.len() / lines < 400
        })
}

/// Reads a file. Only what it defines, unless `mentions`.
pub fn read(path: &str, text: &str, mentions: bool) -> Said {
    let Some(lang) = Lang::of(path).filter(|l| by_hand(*l, text)) else {
        return Said::default();
    };
    match lang {
        Lang::Php => of_php(lang, text, mentions),
        Lang::Blade => {
            if !mentions {
                return Said::default();
            }
            let view = blade::read(text);
            let mut said = of_php(lang, &view.php, true);
            said.seen.extend(view.seen);
            said.seen.sort_by_key(|s| (s.at.start, s.at.end));
            said
        }
        Lang::Vue => {
            let (code, tags) = vue::read(text);
            let mut said = of_other(lang, &code, path);
            for at in tags {
                let name = pascal(text.get(at.clone()).unwrap_or_default());
                // What the script takes in says where it is from.
                let taken = said
                    .seen
                    .iter()
                    .find(|s| s.name == name && matches!(s.what, What::Taken(..)));
                let what = taken.map_or(What::Name(Role::Value), |s| s.what.clone());
                said.seen.push(Seen {
                    at: at.clone(),
                    whole: at,
                    name,
                    what,
                });
            }
            said.seen.sort_by_key(|s| (s.at.start, s.at.end));
            said
        }
        _ => of_other(lang, text, path),
    }
}

fn of_php(lang: Lang, text: &str, mentions: bool) -> Said {
    let Some(tree) = parse(&lang.grammar(), text) else {
        return Said::default();
    };
    let defs = php::outline(tree.root_node(), text);
    let (seen, given) = if mentions {
        php::read(tree.root_node(), text, &defs, lang == Lang::Blade)
    } else {
        Default::default()
    };
    Said { defs, seen, given }
}

fn of_other(lang: Lang, text: &str, path: &str) -> Said {
    let Some(tree) = parse(&lang.grammar(), text) else {
        return Said::default();
    };
    let read = other::read(tree.root_node(), text, path, lang.family());
    Said {
        defs: read.defs,
        seen: read.seen,
        given: Vec::new(),
    }
}

/// `order-card` is `OrderCard`.
pub fn pascal(name: &str) -> String {
    name.split(['-', '_'])
        .map(|part| {
            let mut letters = part.chars();
            letters
                .next()
                .map(|c| c.to_uppercase().chain(letters).collect::<String>())
                .unwrap_or_default()
        })
        .collect()
}
