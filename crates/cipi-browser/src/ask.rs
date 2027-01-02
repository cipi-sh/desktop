//! What an extension may ask of the vault, and what it is told.
//!
//! Lists have names, never secrets. A password leaves the vault one at a time,
//! because somebody chose it, and only for a page it is of.

use cipi_vault::{
    generate, Code, Id, Item, ItemData, ItemDraft, Login, Recipe, Secret, VaultData, VaultError,
};
use serde::{Deserialize, Serialize};

use crate::place::{nearest, Fit, Place};

/// What is shown of a password in the browser.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Found {
    /// Its id.
    pub id: Id,
    /// Its name.
    pub name: String,
    /// Its username.
    pub username: String,
    /// The address it was saved for, when it is not the one of the page.
    pub of: Option<String>,
    /// Whether it may be used on the page as it is.
    pub fits: bool,
    /// Whether it has a one-time code.
    pub code: bool,
}

/// What fills in a page.
#[derive(Debug, Serialize)]
pub struct Filling {
    /// The username.
    pub username: String,
    /// The password.
    pub password: Secret,
    /// Its one-time code of now, when it has one.
    pub code: Option<Code>,
}

/// What was typed in a page, against what the vault has.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "snake_case")]
pub enum Weighed {
    /// The vault has it as it is.
    Same,
    /// Nothing like it.
    New,
    /// A password the vault has, with another secret.
    Changed {
        /// The item. Not `id`: that is of the message it goes in.
        item: Id,
        /// Its name.
        name: String,
    },
}

/// What was typed in a page.
#[derive(Debug, Clone, Deserialize)]
pub struct Typed {
    /// The username; empty when the page had none.
    #[serde(default)]
    pub username: String,
    /// The password.
    pub password: Secret,
    /// The item to change; `None` makes a new one.
    #[serde(default)]
    pub item: Option<Id>,
}

fn logins(data: &VaultData) -> impl Iterator<Item = (&Item, &Login)> {
    data.items.iter().filter_map(|item| match &item.data {
        ItemData::Login(login) if item.trashed_at.is_none() => Some((item, login)),
        _ => None,
    })
}

fn found(item: &Item, login: &Login, fit: Option<Fit>) -> Found {
    Found {
        id: item.id.clone(),
        name: item.name.clone(),
        username: login.username.clone(),
        of: match fit {
            Some(Fit::Same) => None,
            _ => login
                .urls
                .iter()
                .find_map(|url| Place::read(url))
                .map(|place| place.host),
        },
        fits: fit.is_some(),
        code: !login.codes.is_empty(),
    }
}

/// The passwords of a page: those of its own address first, then those used
/// last.
#[must_use]
pub fn find(data: &VaultData, page: &Place) -> Vec<Found> {
    let mut all: Vec<_> = logins(data)
        .filter_map(|(item, login)| Some((nearest(&login.urls, page)?, item, login)))
        .collect();
    all.sort_by_key(|(fit, item, _)| {
        (
            *fit,
            std::cmp::Reverse(item.last_used_at),
            item.name.to_lowercase(),
        )
    });
    all.into_iter()
        .map(|(fit, item, login)| found(item, login, Some(fit)))
        .collect()
}

/// The passwords with these words in the name, the username or the address.
#[must_use]
pub fn search(data: &VaultData, text: &str, page: Option<&Place>) -> Vec<Found> {
    let words: Vec<String> = text.split_whitespace().map(str::to_lowercase).collect();
    if words.is_empty() {
        return Vec::new();
    }
    let mut all: Vec<Found> = logins(data)
        .filter(|(item, login)| {
            let about = format!("{} {} {}", item.name, login.username, login.urls.join(" "));
            let about = about.to_lowercase();
            words.iter().all(|word| about.contains(word))
        })
        .map(|(item, login)| found(item, login, page.and_then(|p| nearest(&login.urls, p))))
        .collect();
    all.sort_by_key(|f| (!f.fits, f.name.to_lowercase()));
    all.truncate(50);
    all
}

fn login<'a>(data: &'a VaultData, id: &str) -> Result<(&'a Item, &'a Login), VaultError> {
    logins(data)
        .find(|(item, _)| item.id == id)
        .ok_or_else(|| VaultError::NotFound("password".to_owned()))
}

/// One password, for a page it is of.
pub fn fill(data: &VaultData, id: &str, page: &Place, now: u64) -> Result<Filling, VaultError> {
    let (item, login) = login(data, id)?;
    if nearest(&login.urls, page).is_none() {
        return Err(VaultError::Invalid(
            "This password was saved for another site.".to_owned(),
        ));
    }
    Ok(Filling {
        username: login.username.clone(),
        password: login.password.clone(),
        code: item.code(0).ok().map(|totp| totp.at(now)),
    })
}

/// What was typed, against what the vault has for that page.
#[must_use]
pub fn weigh(data: &VaultData, page: &Place, typed: &Typed) -> Weighed {
    let here: Vec<_> = logins(data)
        .filter(|(_, login)| nearest(&login.urls, page).is_some())
        .collect();
    if here
        .iter()
        .any(|(_, l)| l.password == typed.password && same_user(&l.username, &typed.username))
    {
        return Weighed::Same;
    }
    let named: Vec<_> = here
        .iter()
        .filter(|(_, l)| same_user(&l.username, &typed.username))
        .collect();
    match named.as_slice() {
        // Without a username it can only be of the one that is there.
        [(item, _)] => Weighed::Changed {
            item: item.id.clone(),
            name: item.name.clone(),
        },
        _ => Weighed::New,
    }
}

/// A form for a new password often has no username.
fn same_user(saved: &str, typed: &str) -> bool {
    let typed = typed.trim();
    typed.is_empty() || saved.trim().eq_ignore_ascii_case(typed)
}

/// The title of a page to sign in says "Sign in": its address names it better.
fn name_for(page: &Place) -> String {
    let host = page.host.as_str();
    match page.port {
        Some(port) => format!("{host}:{port}"),
        None => host.to_owned(),
    }
}

/// Keeps what was typed in a page. Returns the item.
pub fn save(
    data: &mut VaultData,
    page: &Place,
    url: &str,
    typed: Typed,
    now: u64,
) -> Result<Id, VaultError> {
    if typed.password.is_empty() {
        return Err(VaultError::Invalid("There is no password.".to_owned()));
    }
    let Some(id) = typed.item else {
        return data.save_item(
            ItemDraft {
                id: None,
                project_id: None,
                folder: String::new(),
                name: name_for(page),
                favorite: false,
                tags: Vec::new(),
                notes: Secret::default(),
                data: ItemData::Login(Login {
                    username: typed.username.trim().to_owned(),
                    password: typed.password,
                    urls: vec![url.to_owned()],
                    ..Login::default()
                }),
            },
            now,
        );
    };
    let (item, old) = login(data, &id)?;
    if nearest(&old.urls, page).is_none() {
        return Err(VaultError::Invalid(
            "This password was saved for another site.".to_owned(),
        ));
    }
    let mut new = old.clone();
    new.password = typed.password;
    let draft = draft_of(item, new);
    data.save_item(draft, now)
}

/// Uses a password on this page too, from now on.
pub fn also(data: &mut VaultData, id: &str, url: &str, now: u64) -> Result<(), VaultError> {
    let (item, old) = login(data, id)?;
    let mut new = old.clone();
    new.urls.push(url.to_owned());
    let draft = draft_of(item, new);
    data.save_item(draft, now).map(|_| ())
}

fn draft_of(item: &Item, login: Login) -> ItemDraft {
    ItemDraft {
        id: Some(item.id.clone()),
        project_id: item.project_id.clone(),
        folder: item.folder.clone(),
        name: item.name.clone(),
        favorite: item.favorite,
        tags: item.tags.clone(),
        notes: item.notes.clone(),
        data: ItemData::Login(login),
    }
}

/// A new password, as the generator of the vault makes them.
pub fn make() -> Result<String, VaultError> {
    let made = generate(&Recipe::default())?;
    Ok(made.password.expose().to_owned())
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing, clippy::panic)]
mod tests {
    use super::*;

    fn place(url: &str) -> Place {
        Place::read(url).unwrap()
    }

    fn typed(username: &str, password: &str) -> Typed {
        Typed {
            username: username.to_owned(),
            password: password.into(),
            item: None,
        }
    }

    fn vault() -> VaultData {
        let mut data = VaultData::default();
        for (name, username, password, url) in [
            ("Shop", "ada", "one", "https://shop.example.com"),
            ("Shop, as admin", "root", "two", "https://example.com"),
            ("Bank", "ada", "three", "https://bank.test"),
        ] {
            let draft = ItemDraft {
                id: None,
                project_id: None,
                folder: "Work".to_owned(),
                name: name.to_owned(),
                favorite: true,
                tags: vec!["a".to_owned()],
                notes: "a note".into(),
                data: ItemData::Login(Login {
                    username: username.to_owned(),
                    password: password.into(),
                    urls: vec![url.to_owned()],
                    ..Login::default()
                }),
            };
            data.save_item(draft, 1).unwrap();
        }
        data
    }

    #[test]
    fn a_page_has_its_own_first_and_no_secret_in_the_list() {
        let data = vault();
        let here = find(&data, &place("https://shop.example.com"));
        assert_eq!(
            here.iter()
                .map(|f| (f.name.as_str(), f.of.as_deref()))
                .collect::<Vec<_>>(),
            [("Shop", None), ("Shop, as admin", Some("example.com"))]
        );
        let text = serde_json::to_string(&here).unwrap();
        assert!(!text.contains("one") && !text.contains("two"), "{text}");
        assert!(find(&data, &place("https://elsewhere.net")).is_empty());
    }

    #[test]
    fn a_password_goes_only_to_a_page_it_is_of() {
        let mut data = vault();
        let bank = search(&data, "BANK ada", None).remove(0);
        assert!(!bank.fits);
        let page = place("https://bank.test");
        assert_eq!(
            fill(&data, &bank.id, &page, 5).unwrap().password.expose(),
            "three"
        );
        let other = place("https://bank.test.evil.net");
        assert!(fill(&data, &bank.id, &other, 5).is_err());
        also(&mut data, &bank.id, "https://my-bank.test", 9).unwrap();
        assert!(fill(&data, &bank.id, &place("https://my-bank.test"), 5).is_ok());
        let kept = data.item(&bank.id).unwrap();
        assert!(kept.favorite && kept.folder == "Work" && kept.notes.expose() == "a note");
        data.trash_items(std::slice::from_ref(&bank.id), 9).unwrap();
        assert!(fill(&data, &bank.id, &page, 5).is_err());
    }

    #[test]
    fn what_is_typed_is_new_changed_or_the_same() {
        let mut data = vault();
        let page = place("https://shop.example.com");
        assert_eq!(weigh(&data, &page, &typed("ADA ", "one")), Weighed::Same);
        assert_eq!(weigh(&data, &page, &typed("", "two")), Weighed::Same);
        assert_eq!(weigh(&data, &page, &typed("bob", "one")), Weighed::New);
        // Two are there, and nothing says which one.
        assert_eq!(weigh(&data, &page, &typed("", "four")), Weighed::New);
        let Weighed::Changed { item: id, name } = weigh(&data, &page, &typed("ada", "four")) else {
            panic!("it has another password");
        };
        assert_eq!(name, "Shop");
        let mut new = typed("ada", "four");
        new.item = Some(id.clone());
        save(&mut data, &page, "https://shop.example.com", new.clone(), 9).unwrap();
        let ItemData::Login(login) = &data.item(&id).unwrap().data else {
            panic!("it is a login");
        };
        assert_eq!(login.password.expose(), "four");
        assert_eq!(login.history[0].password.expose(), "one");
        assert!(save(
            &mut data,
            &place("https://evil.net"),
            "https://evil.net",
            new,
            9
        )
        .is_err());
    }

    #[test]
    fn a_new_one_is_named_after_its_site() {
        let mut data = vault();
        let page = place("http://localhost:3000");
        let id = save(
            &mut data,
            &page,
            "http://localhost:3000",
            typed(" eve ", "x"),
            9,
        )
        .unwrap();
        let item = data.item(&id).unwrap();
        assert_eq!(item.name, "localhost:3000");
        assert_eq!(item.data.detail(), "eve");
        assert!(save(
            &mut data,
            &page,
            "http://localhost:3000",
            typed("eve", ""),
            9
        )
        .is_err());
    }

    #[test]
    fn a_password_is_made() {
        assert!(make().unwrap().len() >= 16);
    }
}
