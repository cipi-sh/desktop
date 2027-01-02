//! The passwords of Cipi in the browsers of this computer.
//!
//! The extension of the browser talks to a small program that the browser
//! itself starts ([`host`]), and that one to the app, over a socket only this
//! user can open. Nothing listens on the network, and no web page can take part.
//!
//! - [`ask`] is what an extension may ask of the vault.
//! - [`place`] says whether a password is of the page that is open.
//! - [`wire`] is how the three write to each other.
//! - [`browsers`] finds the browsers, and tells them about the program.
//! - [`pair`] remembers which of them the user let in.

pub mod ask;
pub mod browsers;
pub mod host;
pub mod pair;
pub mod place;
pub mod wire;
