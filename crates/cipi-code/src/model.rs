//! What a file says: what it defines, and what it mentions.

use std::ops::Range;

use serde::Serialize;

/// What something is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    /// A class.
    Class,
    /// What classes promise to have.
    Interface,
    /// Members a class takes in, or what a type of Rust can do.
    Trait,
    /// A list of cases.
    Enum,
    /// A structure.
    Struct,
    /// Another name for a type.
    Type,
    /// A module.
    Module,
    /// A function by itself.
    Function,
    /// A function of a class.
    Method,
    /// A value of a class.
    Property,
    /// What does not change.
    Constant,
    /// One of an enum.
    Case,
    /// A name inside a function.
    Variable,
    /// What writes code.
    Macro,
    /// A file: a view, a component.
    File,
}

impl Kind {
    /// Whether it has members.
    pub fn holds(self) -> bool {
        matches!(
            self,
            Self::Class | Self::Interface | Self::Trait | Self::Enum | Self::Struct | Self::Type
        )
    }
}

/// How a class is tied to another.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Tie {
    /// It is one, with more.
    Extends,
    /// It does what the other promises.
    Implements,
    /// It takes its members in.
    Uses,
    /// What it does not have, it asks to the other.
    Mixin,
}

/// Another class a class is tied to.
#[derive(Debug, Clone, PartialEq)]
pub struct Parent {
    /// Its full name.
    pub name: String,
    /// How.
    pub tie: Tie,
    /// What its templates are here.
    pub of: Vec<Ty>,
}

/// What a value is, as far as the file alone says it.
#[derive(Debug, Clone, PartialEq, Default)]
pub enum Ty {
    /// Nobody says.
    #[default]
    Unknown,
    /// A class, with what it is made of: a collection of users.
    Class(String, Vec<Ty>),
    /// Many of something.
    List(Box<Ty>),
    /// A name that stands for a type: `TModel`.
    Template(String),
    /// The class it was asked to.
    This,
    /// What a member of something is.
    Member(Box<Ty>, Want, String),
    /// What a function gives back, under the names it may have.
    Function(Vec<String>),
    /// One of many.
    Item(Box<Ty>),
    /// What whoever shows this view gives it under a name.
    Given(String),
}

impl Ty {
    /// A class made of nothing else.
    pub fn class(name: impl Into<String>) -> Self {
        Self::Class(name.into(), Vec::new())
    }

    /// This, or `other` when nobody says.
    #[must_use]
    pub fn or(self, other: impl FnOnce() -> Self) -> Self {
        if self == Self::Unknown {
            other()
        } else {
            self
        }
    }
}

/// Which members are asked for: a property and a method can share a name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Want {
    /// One that is called.
    Method,
    /// One that holds a value.
    Property,
    /// A constant or a case.
    Constant,
}

impl Want {
    /// Whether a definition answers.
    pub fn is(self, kind: Kind) -> bool {
        match self {
            Self::Method => kind == Kind::Method,
            Self::Property => kind == Kind::Property,
            Self::Constant => matches!(kind, Kind::Constant | Kind::Case),
        }
    }
}

/// Something a file defines.
#[derive(Debug, Clone, PartialEq)]
#[allow(clippy::struct_excessive_bools)]
pub struct Def {
    /// Its short name.
    pub name: String,
    /// Its name with where it is: `App\Models\User`. Empty for members.
    pub full: String,
    /// What it is.
    pub kind: Kind,
    /// Where its name is.
    pub at: Range<usize>,
    /// Where all of it is.
    pub whole: Range<usize>,
    /// The definition it is a member of.
    pub inside: Option<usize>,
    /// What it is tied to.
    pub parents: Vec<Parent>,
    /// The names that stand for types in it.
    pub templates: Vec<String>,
    /// Asked to the class, not to one of it.
    pub fixed: bool,
    /// Only for the class itself.
    pub private: bool,
    /// Without a body: who extends the class writes it.
    pub open: bool,
    /// Only a comment says it is there.
    pub told: bool,
    /// What it holds or gives back.
    pub ty: Ty,
    /// Its first line.
    pub says: String,
    /// What its comment says.
    pub about: String,
}

impl Def {
    /// A definition with only what every one has.
    pub fn new(name: &str, kind: Kind, at: Range<usize>, whole: Range<usize>) -> Self {
        Self {
            name: name.to_owned(),
            full: String::new(),
            kind,
            at,
            whole,
            inside: None,
            parents: Vec::new(),
            templates: Vec::new(),
            fixed: false,
            private: false,
            open: false,
            told: false,
            ty: Ty::Unknown,
            says: String::new(),
            about: String::new(),
        }
    }
}

/// Something a file mentions.
#[derive(Debug, Clone, PartialEq)]
pub struct Seen {
    /// Where the name is.
    pub at: Range<usize>,
    /// The name with what comes before it: `Models\User`.
    pub whole: Range<usize>,
    /// The name.
    pub name: String,
    /// What it is a mention of.
    pub what: What,
}

/// Something given to a view.
#[derive(Debug, Clone, PartialEq)]
pub struct Given {
    /// The view.
    pub view: String,
    /// The name it has there. Empty: what is public in `ty` is given, as
    /// components do.
    pub name: String,
    /// What it is.
    pub ty: Ty,
    /// Where it is given.
    pub at: Range<usize>,
}

/// What a mention is of.
#[derive(Debug, Clone, PartialEq)]
pub enum What {
    /// The name of a definition of this file.
    Def(usize),
    /// A class, by its full name.
    Class(String),
    /// A class, where it is brought into the file. With another name, maybe.
    Import(String, Option<String>),
    /// A function, by the names it may have.
    Function(Vec<String>),
    /// A constant, by the names it may have.
    Constant(Vec<String>),
    /// A member of something.
    Member(Ty, Want),
    /// A variable, and the scope it lives in.
    Variable(Range<usize>),
    /// A text that stands for a file or a name: a view, a route.
    Text(Text),
    /// A name nobody says more about.
    Name(Role),
    /// Something of a module: of `./orders`, `Order`.
    Taken(String, String),
}

/// What a text stands for, in Laravel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Text {
    /// `view('orders.index')`.
    View,
    /// `route('orders.show')`.
    Route,
    /// `config('app.name')`.
    Config,
    /// `__('messages.welcome')`.
    Translation,
    /// `<x-button>`.
    Component,
    /// `<livewire:cart>`.
    Livewire,
    /// `Inertia::render('Orders/Index')`.
    Page,
    /// `import … from './orders'`.
    Module,
}

/// What a name can be, from where it is written.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    /// Only a type.
    Type,
    /// Anything.
    Value,
}
