//! SQL as text: reading it into tokens, cutting it into statements, telling
//! what a statement does, and writing statements.

pub(crate) mod classify;
pub(crate) mod dialect;
pub(crate) mod lex;
pub(crate) mod split;
pub(crate) mod stmt;
