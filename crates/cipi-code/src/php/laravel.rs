//! What Laravel knows and PHP does not: texts that stand for files, and what
//! the functions it is given receive.

use crate::model::{Text, Ty};

/// The text a function takes that stands for something, and which argument it
/// is. `class` is the one it is asked to.
pub fn text_of(class: Option<&str>, name: &str) -> Option<(Text, usize)> {
    Some(match (class, name) {
        (None, "view") | (Some("View"), "make" | "first" | "exists") => (Text::View, 0),
        (Some("Route"), "view") => (Text::View, 1),
        (Some("Route" | "Volt"), _) | (Some("Lang" | "Config"), "has" | "set") => return None,
        (_, "view" | "markdown") => (Text::View, 0),
        // Symfony's.
        (Some(_) | None, "render" | "renderView" | "renderBlock" | "htmlTemplate")
            if class != Some("Inertia") =>
        {
            (Text::View, 0)
        }
        (None, "route" | "to_route") => (Text::Route, 0),
        (_, "route" | "signedRoute" | "temporarySignedRoute" | "routeIs") => (Text::Route, 0),
        (None, "config") | (Some("Config"), _) => (Text::Config, 0),
        (None, "__" | "trans" | "trans_choice") | (Some("Lang"), _) => (Text::Translation, 0),
        (None, "inertia") | (Some("Inertia"), "render") => (Text::Page, 0),
        _ => return None,
    })
}

/// What the first parameter of a function given to `name` is, when nobody
/// writes it: one of the many it goes through, or what is being built.
pub fn first_parameter(name: &str, on: &Ty) -> Ty {
    if *on == Ty::Unknown {
        return Ty::Unknown;
    }
    match name {
        "each" | "map" | "filter" | "reject" | "flatMap" | "first" | "last" | "every" | "some"
        | "contains" | "sortBy" | "sortByDesc" | "groupBy" | "keyBy" | "mapWithKeys"
        | "partition" | "sum" | "avg" | "min" | "max" | "transform" | "unique" | "firstWhere"
        | "sole" | "takeWhile" | "skipWhile" | "takeUntil" | "skipUntil" | "mapToGroups"
        | "countBy" | "through" | "eachById" | "lazy" | "sort" => Ty::Item(Box::new(on.clone())),
        "tap" | "when" | "unless" | "where" | "orWhere" | "whereNot" | "orWhereNot" | "pipe" => {
            on.clone()
        }
        "chunk" | "chunkById" => Ty::List(Box::new(Ty::Item(Box::new(on.clone())))),
        _ => Ty::Unknown,
    }
}
