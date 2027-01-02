//! From what a file says to what it means: which class a value is of, and
//! where its members are.

use std::collections::HashMap;
use std::sync::Arc;

use crate::lang::Family;
use crate::model::{Kind, Tie, Ty, Want};
use crate::other::modules::{fits, folder};
use crate::project::{last, Place, Project};

const MODEL: &str = "Illuminate\\Database\\Eloquent\\Model";
const BUILDER: &str = "Illuminate\\Database\\Eloquent\\Builder";
const COLLECTION: &str = "Illuminate\\Database\\Eloquent\\Collection";
const RELATIONS: &str = "Illuminate\\Database\\Eloquent\\Relations\\";
const LOGGED_IN: &str = "Illuminate\\Contracts\\Auth\\Authenticatable";
/// Types that go round in circles stop here.
const DEEP: usize = 90;

/// Where a type is written: what its words mean.
#[derive(Debug, Clone)]
pub struct Here {
    /// The file.
    pub path: Arc<str>,
    /// Its languages.
    pub family: Family,
    /// What `static` is.
    pub this: Ty,
    /// What its templates are.
    pub of: HashMap<String, Ty>,
}

impl Here {
    /// A file, outside of every class.
    pub fn new(path: &str, family: Family) -> Self {
        Self {
            path: Arc::from(path),
            family,
            this: Ty::Unknown,
            of: HashMap::new(),
        }
    }
}

/// A member that was found, and where its words are written.
#[derive(Debug, Clone)]
pub struct Member {
    /// Where it is.
    pub place: Place,
    /// What the words of its type mean.
    pub here: Here,
    /// What it gives, when that is not in its type.
    pub gives: Option<Ty>,
}

impl Project {
    // ── Classes ─────────────────────────────────────────────────────────

    /// Where a class is. Of a language that is not PHP, a class can be in
    /// more than one place: what comes first is where its name is.
    pub fn class(&mut self, name: &str, here: &Here) -> Vec<Place> {
        if here.family == Family::Php {
            if name.starts_with("class@") {
                let all = self.parts(&name.to_lowercase(), Family::Php);
                return all.into_iter().filter(|p| p.path == here.path).collect();
            }
            return self.php(name, Kind::holds);
        }
        let holds = |k: Kind| k.holds();
        let Some(main) = self.other(name, here, holds).into_iter().next() else {
            return Vec::new();
        };
        self.with_parts(main)
    }

    fn with_parts(&self, main: Place) -> Vec<Place> {
        let Some(def) = self.def(&main) else {
            return Vec::new();
        };
        let family = self.file(&main.path).map_or(Family::Js, |f| f.family);
        let all = self.parts(&def.full, family);
        let twins = all
            .iter()
            .filter(|p| self.def(p).is_some_and(|d| !d.at.is_empty()))
            .count();
        let near = folder(&main.path).to_owned();
        let mut out = vec![main.clone()];
        out.extend(all.into_iter().filter(|p| {
            let part = self
                .def(p)
                .is_some_and(|d| d.at.is_empty() || family == Family::Ruby);
            *p != main && part && (twins < 2 || folder(&p.path).starts_with(&near))
        }));
        out
    }

    /// What a name is in a language that is not PHP, the likeliest first:
    /// from the module it says, from the same file, from nearby.
    pub fn other(&self, name: &str, here: &Here, wanted: impl Fn(Kind) -> bool) -> Vec<Place> {
        if let Some((path, name)) = name.strip_prefix('=').and_then(|n| n.split_once('#')) {
            let all = self.named(name, here.family);
            return all
                .into_iter()
                .filter(|p| p.path.as_ref() == path)
                .take(1)
                .collect();
        }
        let (module, word) = name
            .split_once('#')
            .map_or((None, name), |(m, w)| (Some(m), w));
        let mut all: Vec<(usize, Place)> = Vec::new();
        for place in self.named(word, here.family) {
            let Some(def) = self.def(&place).filter(|d| wanted(d.kind)) else {
                continue;
            };
            // Members are asked to something, except the ones of an object
            // nobody gave a name to.
            if def.inside.is_some() && !matches!(def.kind, Kind::Constant) {
                continue;
            }
            let fit = module.map_or(Some(0), |m| fits(m, &place.path));
            let Some(fit) = fit else { continue };
            let same = if module.is_none() && place.path == here.path {
                500
            } else {
                0
            };
            all.push((fit + same + near(&place.path, &here.path), place));
        }
        all.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.path.cmp(&b.1.path)));
        let best = all.first().map_or(0, |a| a.0);
        // The file or the module says which one: the others are not it.
        if best >= 500 || module.is_some() {
            all.retain(|(score, _)| *score == best);
        }
        all.into_iter().map(|(_, p)| p).collect()
    }

    /// Whether a class is another one, or comes from it.
    pub fn is(&mut self, name: &str, other: &str) -> bool {
        let here = Here::new("", Family::Php);
        let mut left = vec![name.to_owned()];
        let mut seen = Vec::new();
        while let Some(name) = left.pop() {
            if name.eq_ignore_ascii_case(other) {
                return true;
            }
            if seen.contains(&name) || seen.len() > 60 {
                continue;
            }
            for place in self.class(&name, &here) {
                let parents = self.def(&place).map(|d| d.parents.clone());
                left.extend(
                    parents
                        .into_iter()
                        .flatten()
                        .filter(|p| matches!(p.tie, Tie::Extends | Tie::Implements))
                        .map(|p| p.name),
                );
            }
            seen.push(name);
        }
        false
    }

    // ── Values ──────────────────────────────────────────────────────────

    /// The class of a value: never a name that stands for another.
    pub fn solve(&mut self, ty: &Ty, here: &Here) -> Ty {
        self.solved(ty, here, 0)
    }

    fn solved(&mut self, ty: &Ty, here: &Here, deep: usize) -> Ty {
        if deep > DEEP {
            return Ty::Unknown;
        }
        match ty {
            Ty::Unknown => Ty::Unknown,
            Ty::Class(name, of) => {
                let of: Vec<Ty> = of.iter().map(|t| self.solved(t, here, deep + 1)).collect();
                if name == "static" {
                    return match &here.this {
                        Ty::Class(this, _) => Ty::Class(this.clone(), of),
                        _ => Ty::Unknown,
                    };
                }
                if here.family == Family::Php || name.starts_with('=') {
                    return Ty::Class(name.clone(), of);
                }
                if let Some(p) = self.other(name, here, Kind::holds).into_iter().next() {
                    return Ty::Class(format!("={}#{}", p.path, last(name)), of);
                }
                // Not a class: a value with a name, outside of every function.
                let value = self
                    .other(name, here, |k| matches!(k, Kind::Constant | Kind::Variable))
                    .into_iter()
                    .next();
                let Some((ty, here)) = value
                    .map(|p| self.at(&p, here))
                    .filter(|(t, _)| *t != Ty::Unknown)
                else {
                    return Ty::Unknown;
                };
                self.solved(&ty, &here, deep + 1)
            }
            Ty::List(of) => Ty::List(Box::new(self.solved(of, here, deep + 1))),
            Ty::Given(name) => self.given(&here.path, name).map_or(Ty::Unknown, |g| g.0),
            Ty::Template(name) => here.of.get(name).cloned().unwrap_or_default(),
            Ty::This => here.this.clone(),
            Ty::Item(of) => {
                let of = self.solved(of, here, deep + 1);
                self.item(of)
            }
            Ty::Function(names) => {
                let found = self.function(names, here);
                let Some(place) = found.into_iter().next() else {
                    return Ty::Unknown;
                };
                let (ty, here) = self.at(&place, here);
                self.solved(&ty, &here, deep + 1)
            }
            Ty::Member(of, want, name) => {
                let of = self.solved(of, here, deep + 1);
                let Some(found) = self.member(&of, *want, name, here) else {
                    return Ty::Unknown;
                };
                if let Some(gives) = found.gives {
                    return gives;
                }
                let ty = self
                    .def(&found.place)
                    .map(|d| d.ty.clone())
                    .unwrap_or_default();
                let mut ty = self.solved(&ty, &found.here, deep + 1);
                if ty == Ty::Unknown && name == "user" && found.place.path.contains("/Illuminate/")
                {
                    ty = Ty::class(LOGGED_IN);
                }
                self.known(ty)
            }
        }
    }

    /// What a view is given under a name: what it is, and where.
    pub fn given(
        &mut self,
        path: &str,
        name: &str,
    ) -> Option<(Ty, String, std::ops::Range<usize>)> {
        let view = crate::laravel::view_of(path)?;
        let mut whole = None;
        for file in self.with(std::slice::from_ref(&view), &[Family::Php]) {
            let Some(said) = self.said(&file) else {
                continue;
            };
            let here = Here::new(&file, Family::Php);
            for given in said.given.iter().filter(|g| g.view == view) {
                if given.name == name {
                    let ty = self.solve(&given.ty, &here);
                    if ty != Ty::Unknown {
                        return Some((ty, file.to_string(), given.at.clone()));
                    }
                    whole.get_or_insert((ty, file.to_string(), given.at.clone()));
                } else if given.name.is_empty() && whole.is_none() {
                    // A component gives what it has.
                    let found = self.member(&given.ty, Want::Property, name, &here);
                    if let Some(found) = found.filter(|f| f.place.path.as_ref() == file.as_ref()) {
                        let def = self.def(&found.place).cloned()?;
                        let ty = self.solve(&def.ty, &found.here);
                        whole = Some((ty, file.to_string(), def.at));
                    }
                }
            }
        }
        whole
    }

    /// The type a definition says, and where it says it.
    fn at(&self, place: &Place, here: &Here) -> (Ty, Here) {
        let ty = self.def(place).map(|d| d.ty.clone()).unwrap_or_default();
        (ty, Here::new(&place.path, here.family))
    }

    /// Whoever is logged in is a user of the site.
    fn known(&mut self, ty: Ty) -> Ty {
        match &ty {
            Ty::Class(name, _) if name == LOGGED_IN => {
                let user = "App\\Models\\User";
                if self.php(user, Kind::holds).is_empty() {
                    ty
                } else {
                    Ty::class(user)
                }
            }
            _ => ty,
        }
    }

    /// One of many.
    fn item(&mut self, of: Ty) -> Ty {
        match of {
            Ty::List(of) => *of,
            // `Collection<int, User>` is of users.
            Ty::Class(_, of) if !of.is_empty() => of
                .into_iter()
                .rfind(|t| *t != Ty::Unknown)
                .unwrap_or_default(),
            // The model itself: what was asked to it gives many of it.
            Ty::Class(name, _) if self.is(&name, MODEL) => Ty::class(name),
            _ => Ty::Unknown,
        }
    }

    /// Where a function is.
    pub fn function(&mut self, names: &[String], here: &Here) -> Vec<Place> {
        for name in names {
            let found = if here.family == Family::Php {
                self.php(name, |k| k == Kind::Function)
            } else {
                self.other(name, here, |k| {
                    matches!(
                        k,
                        Kind::Function | Kind::Constant | Kind::Class | Kind::Method | Kind::Macro
                    )
                })
            };
            if !found.is_empty() {
                return found;
            }
        }
        Vec::new()
    }

    // ── Members ─────────────────────────────────────────────────────────

    /// A member of a value, wherever its class has it from.
    pub fn member(&mut self, of: &Ty, want: Want, name: &str, here: &Here) -> Option<Member> {
        let Ty::Class(class, args) = of else {
            return None;
        };
        let mut seen = Vec::new();
        let mut told = None;
        let found = self.find(class, args, want, name, here, of, &mut seen, &mut told);
        // What a comment says is good when nothing else says it.
        let found = found.map(|mut real| {
            let silent = self.def(&real.place).is_some_and(|d| d.ty == Ty::Unknown);
            if let (true, Some(told)) = (silent, &told) {
                let ty = self
                    .def(&told.place)
                    .map(|d| d.ty.clone())
                    .unwrap_or_default();
                let ty = self.solved(&ty, &told.here, 1);
                real.gives = Some(ty).filter(|t| *t != Ty::Unknown);
            }
            real
        });
        let found = found.or(told);
        if here.family != Family::Php {
            return found;
        }
        found.or_else(|| self.magic(class, args, want, name, here))
    }

    #[allow(clippy::too_many_arguments)]
    fn find(
        &mut self,
        class: &str,
        args: &[Ty],
        want: Want,
        name: &str,
        here: &Here,
        this: &Ty,
        seen: &mut Vec<String>,
        told: &mut Option<Member>,
    ) -> Option<Member> {
        if seen.len() > 80 || seen.iter().any(|s| s == class) {
            return None;
        }
        seen.push(class.to_owned());
        let mut parents = Vec::new();
        for place in self.class(class, here) {
            let Some(def) = self.def(&place).cloned() else {
                continue;
            };
            let inner = Here {
                path: place.path.clone(),
                family: here.family,
                this: this.clone(),
                of: def
                    .templates
                    .iter()
                    .cloned()
                    .zip(args.iter().cloned())
                    .collect(),
            };
            for member in self.members(&place) {
                let Some(def) = self.def(&member) else {
                    continue;
                };
                let same = if here.family == Family::Php && want == Want::Method {
                    def.name.eq_ignore_ascii_case(name)
                } else {
                    def.name == name
                };
                // Only PHP has a property and a method with the same name.
                if !same || (here.family == Family::Php && !want.is(def.kind)) {
                    continue;
                }
                let found = Member {
                    place: member.clone(),
                    here: inner.clone(),
                    gives: None,
                };
                if def.told {
                    told.get_or_insert(found);
                } else {
                    return Some(found);
                }
            }
            for parent in def.parents {
                let of: Vec<Ty> = parent
                    .of
                    .iter()
                    .map(|t| self.solved(t, &inner, 1))
                    .collect();
                parents.push((parent, of, inner.clone()));
            }
        }
        // What is taken in comes before what is inherited.
        parents.sort_by_key(|(p, _, _)| match p.tie {
            Tie::Uses => 0,
            Tie::Extends => 1,
            Tie::Implements => 2,
            Tie::Mixin => 3,
        });
        for (parent, of, inner) in parents {
            let name_ = if here.family == Family::Php {
                parent.name
            } else {
                match self.solved(&Ty::class(parent.name), &inner, 1) {
                    Ty::Class(name, _) => name,
                    _ => continue,
                }
            };
            // A mixin answers for itself: `static` there is its own.
            let own = Ty::Class(name_.clone(), of.clone());
            let this = if parent.tie == Tie::Mixin { &own } else { this };
            let found = self.find(&name_, &of, want, name, &inner, this, seen, told);
            if found.is_some() {
                return found;
            }
        }
        None
    }

    /// Every member of a value, each once, with how far up it is: what its
    /// class writes, what it takes in, what it inherits, and what Laravel
    /// answers in its place.
    pub fn every(&mut self, of: &Ty, here: &Here) -> Vec<(Place, usize)> {
        let Ty::Class(class, _) = of else {
            return Vec::new();
        };
        let mut out: Vec<(Place, usize)> = Vec::new();
        let mut known: HashMap<(u8, String), usize> = HashMap::new();
        let mut seen: Vec<String> = Vec::new();
        let mut left: Vec<(String, Here, usize)> = vec![(class.clone(), here.clone(), 0)];
        if here.family == Family::Php && self.is(class, MODEL) || class.starts_with(RELATIONS) {
            left.push((BUILDER.to_owned(), here.clone(), 9));
        }
        let mut next = 0;
        while let Some((class, here, far)) = left.get(next).cloned() {
            next += 1;
            if next > 120 || seen.contains(&class) {
                continue;
            }
            seen.push(class.clone());
            for place in self.class(&class, &here) {
                for member in self.members(&place) {
                    let Some(def) = self.def(&member) else {
                        continue;
                    };
                    let way = match def.kind {
                        Kind::Method => 0,
                        Kind::Property => 1,
                        _ => 2,
                    };
                    let php = here.family == Family::Php;
                    let name = if php && way == 0 {
                        def.name.to_lowercase()
                    } else {
                        def.name.clone()
                    };
                    let told = def.told;
                    if let Some(at) = known.get(&(way, name.clone())).copied() {
                        // What a comment says gives way to what is written.
                        let before = out
                            .get(at)
                            .and_then(|(p, _)| self.def(p))
                            .is_some_and(|d| d.told);
                        if let (true, false, Some(slot)) = (before, told, out.get_mut(at)) {
                            slot.0 = member;
                        }
                    } else {
                        known.insert((way, name), out.len());
                        out.push((member, far));
                    }
                }
                let inner = Here::new(&place.path, here.family);
                for parent in self
                    .def(&place)
                    .map(|d| d.parents.clone())
                    .unwrap_or_default()
                {
                    let name = if here.family == Family::Php {
                        parent.name
                    } else {
                        match self.solved(&Ty::class(parent.name), &inner, 1) {
                            Ty::Class(name, _) => name,
                            _ => continue,
                        }
                    };
                    let step = usize::from(parent.tie != Tie::Uses);
                    left.push((name, inner.clone(), far + step));
                }
            }
        }
        out
    }

    /// The names a view is given by who shows it.
    pub fn given_names(&mut self, path: &str) -> Vec<String> {
        let Some(view) = crate::laravel::view_of(path) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for file in self.with(std::slice::from_ref(&view), &[Family::Php]) {
            let Some(said) = self.said(&file) else {
                continue;
            };
            for given in said.given.iter().filter(|g| g.view == view) {
                if !given.name.is_empty() {
                    out.push(given.name.clone());
                    continue;
                }
                // A component gives what it has in public.
                let here = Here::new(&file, Family::Php);
                let of = self.solve(&given.ty, &here);
                for (place, _) in self.every(&of, &here) {
                    let open = self.def(&place).filter(|d| {
                        d.kind == Kind::Property
                            && d.says.starts_with("public")
                            && place.path == file
                    });
                    out.extend(open.map(|d| d.name.clone()));
                }
            }
        }
        out.sort();
        out.dedup();
        out
    }

    /// What Laravel answers for a class that does not have it.
    fn magic(
        &mut self,
        class: &str,
        args: &[Ty],
        want: Want,
        name: &str,
        here: &Here,
    ) -> Option<Member> {
        let me = Ty::class(class);
        // A trait asks for what the classes that take it in have, and so does
        // a class that is not finished.
        for place in self.class(class, here) {
            let open = self
                .def(&place)
                .is_some_and(|d| d.kind == Kind::Trait || d.open);
            if !open || self.depth > 2 {
                continue;
            }
            self.depth += 1;
            let mut found = None;
            for below in self.descendants(&place).into_iter().take(12) {
                let full = self.def(&below).map(|d| d.full.clone()).unwrap_or_default();
                found = self.member(&Ty::class(full), want, name, here);
                if found.is_some() {
                    break;
                }
            }
            self.depth -= 1;
            if found.is_some() {
                return found;
            }
        }
        let model = self.is(class, MODEL);
        if model && want == Want::Property {
            // A relation, and then an accessor in its two ways.
            let found = self.plain(&me, name, here);
            if let Some(mut found) = found {
                let ty = self
                    .def(&found.place)
                    .map(|d| d.ty.clone())
                    .unwrap_or_default();
                let ty = self.solved(&ty, &found.here, 1);
                found.gives = Some(related(&ty));
                return Some(found);
            }
            let camel = crate::file::pascal(name);
            let getter = self.plain(&me, &format!("get{camel}Attribute"), here);
            return getter.or_else(|| {
                let mut letters = camel.chars();
                let first = letters.next()?.to_lowercase();
                let mut found = self.plain(&me, &first.chain(letters).collect::<String>(), here)?;
                found.gives = Some(Ty::Unknown);
                Some(found)
            });
        }
        if want != Want::Method {
            return None;
        }
        // What `auth()` gives asks the guard for what it does not have.
        if class.eq_ignore_ascii_case("Illuminate\\Contracts\\Auth\\Factory") {
            return self.plain(&Ty::class("Illuminate\\Contracts\\Auth\\Guard"), name, here);
        }
        let of = if model {
            me
        } else if class.eq_ignore_ascii_case(BUILDER) || class.starts_with(RELATIONS) {
            args.first().cloned().unwrap_or_default()
        } else {
            return None;
        };
        let builder = Ty::Class(BUILDER.to_owned(), vec![of.clone()]);
        // `active()` is `scopeActive($query)`.
        let mut scope = "scope".to_owned();
        let mut letters = name.chars();
        scope.extend(letters.next().into_iter().flat_map(char::to_uppercase));
        scope.extend(letters);
        if let Some(mut found) = self.plain(&of, &scope, here) {
            found.gives = Some(builder);
            return Some(found);
        }
        if model || class.starts_with(RELATIONS) {
            return self.plain(&builder, name, here);
        }
        None
    }

    /// A method a class has without any magic.
    fn plain(&mut self, of: &Ty, name: &str, here: &Here) -> Option<Member> {
        let Ty::Class(class, args) = of else {
            return None;
        };
        let (mut seen, mut told) = (Vec::new(), None);
        let found = self.find(
            class,
            args,
            Want::Method,
            name,
            here,
            of,
            &mut seen,
            &mut told,
        );
        found.or(told)
    }
}

/// What a relation gives when it is asked as a property.
fn related(ty: &Ty) -> Ty {
    let Ty::Class(name, of) = ty else {
        return Ty::Unknown;
    };
    let Some(kind) = name.strip_prefix(RELATIONS) else {
        return Ty::Unknown;
    };
    let one = of.first().cloned().unwrap_or_default();
    if kind.contains("Many") {
        Ty::Class(COLLECTION.to_owned(), vec![Ty::Unknown, one])
    } else {
        one
    }
}

/// How near two files are: how much of the way they share.
pub fn near(a: &str, b: &str) -> usize {
    a.split('/')
        .zip(b.split('/'))
        .take_while(|(a, b)| a == b)
        .count()
        .min(9)
}
