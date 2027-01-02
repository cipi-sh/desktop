//! Guesses, from the names and the types in a database, which columns say
//! something about people and which tables are best left without their rows.
//! It looks at no value, and it can be wrong both ways: a person decides.

use serde::Serialize;

use super::mask::{is_json, Mask, MaskRule, Masks};
use crate::conn::Connection;
use crate::error::DbError;
use crate::schema::{self, postgres, Key, Names, Table, TableColumn, TableKind};
use crate::sql::dialect::Dialect;
use crate::value::Kind;

/// How likely a guess is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Confidence {
    /// The name says it.
    Sure,
    /// It depends on what the application keeps there.
    Maybe,
}

/// A column that is likely to be about people, and what to put there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Suggestion {
    /// What to do.
    pub rule: MaskRule,
    /// How likely it is.
    pub confidence: Confidence,
}

/// A table that is best left without its rows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Skip {
    /// Its schema, else empty.
    pub schema: String,
    /// Its name.
    pub table: String,
    /// Why, for a person.
    pub reason: String,
}

/// A column that is about people and cannot be made anonymous.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Blocked {
    /// The schema of its table, else empty.
    pub schema: String,
    /// Its table.
    pub table: String,
    /// Its name.
    pub column: String,
    /// Why, for a person.
    pub reason: String,
}

/// A table to choose from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Listed {
    /// Its schema, else empty.
    pub schema: String,
    /// Its name.
    pub name: String,
    /// About how many rows it has.
    pub rows: Option<u64>,
}

/// What a copy of a database without its people could look like.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Suggested {
    /// The columns to make anonymous. Those of the tables in `skip` are here
    /// too, for who wants their rows all the same.
    pub suggestions: Vec<Suggestion>,
    /// The tables to leave without their rows.
    pub skip: Vec<Skip>,
    /// What would stay as it is. Only leaving out the rows helps.
    pub blocked: Vec<Blocked>,
    /// Every table.
    pub tables: Vec<Listed>,
}

/// Looks at a database and makes suggestions. It only reads the catalog.
pub async fn suggest(conn: &mut dyn Connection, dialect: Dialect) -> Result<Suggested, DbError> {
    let found = schema::objects(conn, dialect).await?;
    let names = schema::names(conn, dialect).await?;
    let parts = if dialect == Dialect::Postgres {
        postgres::parts(conn).await?
    } else {
        Vec::new()
    };
    let mut tables = Vec::new();
    let mut described = Vec::new();
    for entry in found.tables {
        // The parts of a table follow it.
        let part =
            |[_, _, schema, name]: &[String; 4]| *schema == entry.schema && *name == entry.name;
        if entry.kind != TableKind::Table || parts.iter().any(part) {
            continue;
        }
        // Describing a table takes several questions. Most have nothing to
        // describe, which their names tell; the last ones may be cut short.
        let known = names
            .iter()
            .position(|n| n.table == entry.name && n.schema == entry.schema)
            .filter(|at| at + 1 < names.len());
        let dull = known
            .and_then(|at| names.get(at))
            .is_some_and(|names| !is_worth_a_look(names));
        if !dull {
            described.push(schema::table(conn, dialect, &entry.schema, &entry.name).await?);
        }
        tables.push(Listed {
            schema: entry.schema,
            name: entry.name,
            rows: entry.rows,
        });
    }
    let (suggestions, blocked) = guesses(dialect, &described);
    Ok(Suggested {
        suggestions,
        skip: suggest_skips(&described),
        blocked,
        tables,
    })
}

/// Whether the names alone say that there may be something in a table.
fn is_worth_a_look(names: &Names) -> bool {
    let column = |name: &String| TableColumn {
        name: name.clone(),
        type_name: "text".to_owned(),
        kind: Kind::Text,
        nullable: true,
        ..TableColumn::default()
    };
    let table = Table {
        schema: names.schema.clone(),
        name: names.table.clone(),
        kind: TableKind::Table,
        columns: names.columns.iter().map(column).collect(),
        key: Key::None,
        indexes: Vec::new(),
        foreign_keys: Vec::new(),
        referenced_by: Vec::new(),
        triggers: Vec::new(),
        checks: Vec::new(),
    };
    !about(&table).is_empty() || left_out(&table).is_some()
}

/// The columns of some tables that are likely to be about people.
#[must_use]
pub fn suggest_masks(dialect: Dialect, tables: &[Table]) -> Vec<Suggestion> {
    guesses(dialect, tables).0
}

/// The guesses that can be done, and those that cannot.
fn guesses(dialect: Dialect, tables: &[Table]) -> (Vec<Suggestion>, Vec<Blocked>) {
    let (mut can, mut cannot) = (Vec::new(), Vec::new());
    for table in tables.iter().filter(|t| t.kind == TableKind::Table) {
        for mut suggestion in about(table) {
            let tried = |rule: &MaskRule| Masks::new(vec![rule.clone()]).of(dialect, table);
            let mut result = tried(&suggestion.rule);
            // An old hash, in a column too short for a new one.
            if suggestion.rule.mask == Mask::Password && result.is_err() {
                suggestion.rule.mask = Mask::Token;
                result = tried(&suggestion.rule);
            }
            match result {
                Ok(_) => can.push(suggestion),
                Err(error) if suggestion.confidence == Confidence::Sure => cannot.push(Blocked {
                    schema: table.schema.clone(),
                    table: table.name.clone(),
                    column: suggestion.rule.column,
                    reason: error.to_string(),
                }),
                Err(_) => {}
            }
        }
    }
    (can, cannot)
}

/// Those of some tables whose rows are of no use in a copy, or would do
/// something there. One that the rows of others point to is none of them.
#[must_use]
pub fn suggest_skips(tables: &[Table]) -> Vec<Skip> {
    let found: Vec<_> = tables
        .iter()
        .filter_map(|table| Some((table, left_out(table)?)))
        .collect();
    let goes = |schema: &str, name: &str| {
        found
            .iter()
            .any(|(t, _)| t.schema == schema && t.name == name)
    };
    found
        .iter()
        .filter(|(table, _)| {
            let mut from = table.referenced_by.iter();
            from.all(|key| goes(&key.schema, &key.table))
        })
        .map(|(table, reason)| Skip {
            schema: table.schema.clone(),
            table: table.name.clone(),
            reason: (*reason).to_owned(),
        })
        .collect()
}

/// The words of a name: `billingEmail`, `billing_email` and `Billing-Email`
/// are the same two. Digits are words of their own.
fn words(name: &str) -> Vec<String> {
    let mut words: Vec<String> = Vec::new();
    let mut last = ' ';
    for c in name.chars() {
        let new = !last.is_alphanumeric()
            || (c.is_uppercase() && last.is_lowercase())
            || c.is_ascii_digit() != last.is_ascii_digit();
        if c.is_alphanumeric() {
            let plain = match c {
                'à' | 'á' => 'a',
                'è' | 'é' => 'e',
                'ì' | 'í' => 'i',
                'ò' | 'ó' => 'o',
                'ù' | 'ú' => 'u',
                c => c,
            };
            match words.last_mut() {
                Some(word) if !new => word.extend(plain.to_lowercase()),
                _ => words.push(plain.to_lowercase().collect()),
            }
        }
        last = c;
    }
    words
}

/// A name to look for phrases in. They come as lists with commas in between.
struct Name {
    /// Its words, with a space around each.
    spaced: String,
    /// The same without the number at the end: `address_1`.
    unnumbered: String,
    last: String,
}

impl Name {
    fn new(name: &str) -> Self {
        Self::of(words(name))
    }

    fn of(mut words: Vec<String>) -> Self {
        let spaced = format!(" {} ", words.join(" "));
        while words.len() > 1 && words.last().is_some_and(|w| w.parse::<u32>().is_ok()) {
            words.pop();
        }
        Self {
            spaced,
            unnumbered: format!(" {} ", words.join(" ")),
            last: words.pop().unwrap_or_default(),
        }
    }

    /// Whether it ends with one of these, as names do in English:
    /// `billing_first_name`, or `firstname` without anything in between.
    fn ends(&self, phrases: &str) -> bool {
        phrases.split(", ").any(|phrase| {
            let end = format!(" {phrase} ");
            let joined = phrase.contains(' ') && self.last == phrase.replace(' ', "");
            joined || self.unnumbered.ends_with(&end) || self.spaced.ends_with(&end)
        })
    }

    /// Whether one of these is anywhere in it. Italian starts with what it is:
    /// `telefono_casa`.
    fn has(&self, phrases: &str) -> bool {
        let inside = |phrase| self.spaced.contains(&format!(" {phrase} "));
        self.ends(phrases) || phrases.split(", ").any(inside)
    }

    /// Whether it is one of these and nothing else.
    fn is(&self, phrases: &str) -> bool {
        let same = |phrase| self.unnumbered.trim() == phrase || self.spaced.trim() == phrase;
        phrases.split(", ").any(same)
    }

    /// Whether its last word is one of these, or the plural of one.
    fn is_about(&self, list: &str) -> bool {
        let word = self.last.as_str();
        [Some(word), word.strip_suffix('s'), word.strip_suffix("es")]
            .into_iter()
            .flatten()
            .any(|word| list.split(", ").any(|one| one == word))
    }
}

/// Words for people, as tables are called.
const PEOPLE: &str = "\
    admin, administrator, anagrafica, anagrafiche, attendee, author, beneficiary, buyer, \
    candidate, client, cliente, clienti, contact, contatti, contatto, customer, dipendente, \
    dipendenti, doctor, donor, driver, employee, guest, insegnanti, iscritti, iscritto, lead, \
    member, ospiti, participant, passenger, patient, paziente, pazienti, people, person, persona, \
    persone, profile, recipient, soci, socio, staff, student, studente, studenti, subscriber, \
    teacher, user, utente, utenti, visitor, volunteer";

/// Words that go after those without changing what a table is about.
const DETAILS: &str = "data, detail, info, lookup, record";

/// Words for what is sent to people or done for them.
const DEALINGS: &str = "\
    address, appointment, booking, cart, checkout, delivery, deliveries, donation, fattura, \
    fatture, indirizzi, indirizzo, invoice, order, ordine, ordini, prenotazione, prenotazioni, \
    preventivi, preventivo, quote, registration, reservation, shipment, shipping, spedizione, \
    spedizioni";

/// Words for who is not a person, but may be called like one.
const FIRMS: &str = "\
    azienda, aziende, business, companies, company, ditta, ditte, fornitore, fornitori, \
    organisation, organization, supplier, vendor";

/// Words for what people write.
const WRITINGS: &str = "\
    chat, comment, conversation, enquiry, enquiries, feedback, inquiry, inquiries, message, \
    messaggi, reply, replies, review, richieste, submission, ticket";

/// With one of these at the end a name is about something else: when, whether,
/// of which kind.
const NOT_A_VALUE: &str = "\
    algorithm, at, attempts, confirmed, consent, count, country, country code, disabled, driver, \
    enabled, encryption, expires, expiry, format, group, host, id, ids, index, label, lang, \
    language, length, limit, link, locale, method, mode, model, nation, nazione, notification, \
    notifications, on, optin, order, policy, port, position, preference, preferences, prefix, \
    provider, province, provincia, rate, region, sent, slug, sort, state, stato, status, subject, \
    template, tipo, total, type, url, uuid, verificata, verificato, verified, version";

/// After `email`, these make it the mail itself instead of an address.
const PART_OF_MAIL: &str = "name, body, text, html, content, signature, footer";

/// Where a phrase has to be in a name.
#[derive(Clone, Copy)]
enum Place {
    Whole,
    End,
    Any,
}

/// How likely something is in a table about people, in one that has an e-mail
/// address, and in any other.
type Likely = [Option<Confidence>; 3];

const SURE: Option<Confidence> = Some(Confidence::Sure);
const MAYBE: Option<Confidence> = Some(Confidence::Maybe);

const ALWAYS: Likely = [SURE, SURE, SURE];
const PERHAPS: Likely = [MAYBE, MAYBE, MAYBE];

/// What names mean. The first that fits counts.
const HINTS: &[(Mask, Place, Likely, &str)] = &[
    (
        Mask::Null,
        Place::Any,
        ALWAYS,
        "two factor, 2 fa, mfa, otp, totp, recovery codes, remember token",
    ),
    (
        Mask::Password,
        Place::End,
        [SURE, SURE, None],
        "password, passwd, pwd, pass, password hash, password digest",
    ),
    (
        Mask::Token,
        Place::End,
        PERHAPS,
        "password, passwd, pwd, password hash, mac address, wallet address, last four, last 4, \
         nicename",
    ),
    (
        Mask::Token,
        Place::End,
        ALWAYS,
        "token, secret, api key, private key, secret key, access key, consumer key, auth key, \
         activation key, signing key, card number, cvv, cvc",
    ),
    (
        Mask::Ip,
        Place::Any,
        ALWAYS,
        "ip, ip address, ip addr, remote addr, ipv 4, ipv 6",
    ),
    (Mask::Text, Place::End, PERHAPS, "user agent, comment agent"),
    (
        Mask::Email,
        Place::Any,
        ALWAYS,
        "email, emails, e mail, email address, user email, pec",
    ),
    (Mask::Email, Place::End, ALWAYS, "mail"),
    (
        Mask::TaxId,
        Place::Any,
        ALWAYS,
        "codice fiscale, cod fiscale, cod fisc, fiscal code, partita iva, p iva, piva, \
         vat number, vat code, vat no, tax number, ssn, social security number, \
         national insurance number, iban, passport, passport number, numero documento, \
         id card number, driving license, driving licence",
    ),
    (Mask::TaxId, Place::Whole, ALWAYS, "vat"),
    (
        Mask::TaxId,
        Place::Whole,
        [SURE, MAYBE, None],
        "cf, tax code, account number",
    ),
    (
        Mask::TaxId,
        Place::End,
        PERHAPS,
        "license plate, plate number, targa",
    ),
    (
        Mask::Phone,
        Place::Any,
        ALWAYS,
        "phone, phone number, telephone, telefono, cellulare, mobile phone, msisdn, whatsapp, fax",
    ),
    (
        Mask::Phone,
        Place::End,
        ALWAYS,
        "tel, mobile, mobile number, contact number",
    ),
    (
        Mask::City,
        Place::Any,
        ALWAYS,
        "birth place, place of birth, luogo nascita, luogo di nascita, comune nascita, \
         comune di nascita, citta nascita, citta di nascita",
    ),
    (
        Mask::Birthday,
        Place::Any,
        ALWAYS,
        "birthday, birth date, date of birth, dob, data nascita, data di nascita",
    ),
    (
        Mask::Name,
        Place::Any,
        ALWAYS,
        "full name, complete name, nome completo, nome cognome, nome e cognome, cognome nome, \
         nominativo, intestatario",
    ),
    (
        Mask::FirstName,
        Place::Any,
        ALWAYS,
        "first name, given name, middle name, fname, forename",
    ),
    (
        Mask::LastName,
        Place::Any,
        ALWAYS,
        "last name, surname, family name, maiden name, lname, cognome",
    ),
    (
        Mask::Name,
        Place::End,
        ALWAYS,
        "contact name, customer name, client name, recipient name, cardholder name, cardholder, \
         card holder, holder name, account holder, billing name, shipping name, sender name, \
         author name, comment author, guest name, patient name, attendee name, nickname, \
         nome cliente, nome contatto, referente",
    ),
    (Mask::Name, Place::End, [SURE, MAYBE, None], "display name"),
    (Mask::Email, Place::End, PERHAPS, "user name, user login"),
    (
        Mask::Email,
        Place::Whole,
        [MAYBE, None, None],
        "login, nick",
    ),
    (Mask::Company, Place::Any, ALWAYS, "ragione sociale"),
    (
        Mask::Company,
        Place::End,
        [SURE, MAYBE, MAYBE],
        "company, company name, business name, azienda, nome azienda, ditta, organization name, \
         organisation name",
    ),
    (
        Mask::Address,
        Place::Any,
        [SURE, SURE, MAYBE],
        "address, address line, street, street name, indirizzo, residenza, domicilio",
    ),
    (
        Mask::Address,
        Place::Whole,
        [SURE, MAYBE, None],
        "line 1, line 2, line 3, via",
    ),
    (
        Mask::Postcode,
        Place::End,
        [SURE, SURE, MAYBE],
        "postcode, post code, postal code, zip, zip code, codice postale",
    ),
    (Mask::Postcode, Place::Any, [SURE, SURE, None], "cap"),
    (
        Mask::City,
        Place::Any,
        [SURE, SURE, None],
        "city, town, citta, comune, localita",
    ),
    (Mask::Null, Place::End, [MAYBE, MAYBE, None], ON_THE_MAP),
    (
        Mask::Text,
        Place::End,
        [MAYBE, MAYBE, None],
        "note, notes, bio, biography, about, remarks, annotazioni, message, messaggio, comment, \
         comments, commento",
    ),
    (
        Mask::Text,
        Place::Whole,
        PERHAPS,
        "payload, request, response, old values, new values",
    ),
];

const ON_THE_MAP: &str = "latitude, longitude, lat, lng, lon";

/// What a table is about, in whose light its columns are read.
struct Setting {
    name: Name,
    /// Its place in [`Likely`].
    near: usize,
    people: bool,
    firm: bool,
    /// Whether it keeps last names on their own.
    surnames: bool,
}

impl Setting {
    fn of(table: &Table) -> Self {
        let mut all = words(&table.name);
        let name = Name::of(all.clone());
        if name.is_about(DETAILS) {
            all.pop();
        }
        let columns: Vec<Name> = table.columns.iter().map(|c| Name::new(&c.name)).collect();
        let any = |phrases: &str| columns.iter().any(|column| column.ends(phrases));
        // OAuth's clients are programs.
        let people = Name::of(all).is_about(PEOPLE) && !name.has("oauth");
        let near = if people || name.is_about(DEALINGS) {
            0
        } else {
            usize::from(!any("email, mail, pec")) + 1
        };
        Self {
            near,
            people,
            // Jetstream names a team after the person it belongs to.
            firm: name.is_about(FIRMS) || any("personal team"),
            surnames: any("last name, surname, family name, cognome"),
            name,
        }
    }

    /// What one of its columns is, by its name.
    fn guess(&self, name: &Name) -> Option<(Mask, Confidence)> {
        let writing = self.name.is_about(WRITINGS);
        if (self.near == 0 || writing) && name.ends("user url, author url, website, sito web") {
            return Some((Mask::Empty, Confidence::Maybe));
        }
        if name.ends("tax id, vat id, national id") {
            // Elsewhere it may as well be the number of a tax.
            let sure = if self.near < 2 { SURE } else { MAYBE };
            return Some((Mask::TaxId, sure?));
        }
        if name.ends(NOT_A_VALUE) {
            return None;
        }
        if name.is("name, nome") {
            return if self.people && self.surnames {
                Some((Mask::FirstName, Confidence::Sure))
            } else if self.people {
                Some((Mask::Name, Confidence::Sure))
            } else if self.firm {
                Some((Mask::Company, Confidence::Maybe))
            } else {
                // Next to an e-mail address it often is a person's.
                (self.near < 2).then_some((Mask::Name, Confidence::Maybe))
            };
        }
        if writing && name.ends("body, content, text, message, messaggio, testo") {
            return Some((Mask::Text, Confidence::Maybe));
        }
        let of_mail = name.ends(PART_OF_MAIL) && !name.ends("user name");
        HINTS.iter().find_map(|(mask, place, likely, phrases)| {
            let confidence = likely.get(self.near).copied().flatten()?;
            let found = match place {
                Place::Whole => name.is(phrases),
                Place::End => name.ends(phrases),
                Place::Any => name.has(phrases),
            };
            let found = found && !(of_mail && *mask == Mask::Email);
            found.then_some((*mask, confidence))
        })
    }
}

/// What may be about people in a table.
fn about(table: &Table) -> Vec<Suggestion> {
    let mut found = by_key(table);
    let values: Vec<String> = found.iter().map(|s| s.rule.column.clone()).collect();
    let setting = Setting::of(table);
    found.extend(table.columns.iter().filter_map(|column| {
        let name = Name::new(&column.name);
        let mut keys = table.foreign_keys.iter();
        if values.contains(&column.name)
            || (name.last == "id" && keys.any(|key| key.columns.contains(&column.name)))
        {
            return None;
        }
        let (mask, confidence) = setting.guess(&name)?;
        Some(Suggestion {
            rule: rule(table, &column.name, suited(mask, &name, table, column)?),
            confidence,
        })
    }));
    found.extend(posts(table));
    found
}

fn rule(table: &Table, column: &str, mask: Mask) -> MaskRule {
    MaskRule {
        schema: Some(table.schema.clone()).filter(|schema| !schema.is_empty()),
        table: table.name.clone(),
        column: column.to_owned(),
        mask,
        where_column: None,
        in_values: Vec::new(),
    }
}

/// A rule for the rows with one of these keys.
fn rule_for(table: &Table, column: &str, mask: Mask, key: &str, keys: Vec<String>) -> MaskRule {
    MaskRule {
        where_column: Some(key.to_owned()),
        in_values: keys,
        ..rule(table, column, mask)
    }
}

/// A mask that the type of a column can take, or `None` when the type says
/// that the column is not what its name sounds like.
fn suited(mask: Mask, name: &Name, table: &Table, column: &TableColumn) -> Option<Mask> {
    let type_name = column.type_name.to_ascii_lowercase();
    if !column.options.is_empty() || type_name.starts_with("set(") {
        return None;
    }
    if is_json(table, column) {
        return Some(if mask == Mask::Null { mask } else { Mask::Text });
    }
    match column.kind {
        Kind::Integer | Kind::Number => {
            // Flags and small numbers only sound like it: `is_mobile`.
            let small = ["tinyint", "smallint", "mediumint", "year"];
            let long = !small.iter().any(|word| type_name.starts_with(word));
            // `tax_id` points to a tax, and `vat` is how much it is.
            let code = mask == Mask::TaxId && column.kind == Kind::Integer && !name.ends("id, vat");
            let number = code || mask == Mask::Phone || name.ends(ON_THE_MAP);
            (long && number).then_some(Mask::Null)
        }
        Kind::Time => (mask == Mask::Birthday).then_some(mask),
        Kind::Binary => {
            let packed = [Mask::Ip, Mask::Token, Mask::Password, Mask::Null].contains(&mask);
            packed.then_some(Mask::Null)
        }
        Kind::Bool | Kind::Json => None,
        Kind::Other if type_name.ends_with("[]") => Some(Mask::Null),
        // Where there has to be something, it had better not open anything.
        Kind::Text | Kind::Other if mask == Mask::Null && !column.nullable => Some(Mask::Token),
        Kind::Text | Kind::Other => Some(mask),
    }
}

/// What customers wrote with an order and what came in through a form, which
/// `WordPress` keeps among the posts.
fn posts(table: &Table) -> Vec<Suggestion> {
    const ORDERS: &str = "shop_order, shop_order_refund, shop_subscription";
    const FORMS: &str = "flamingo_inbound, flamingo_contact, feedback";
    if !has_columns(
        table,
        &["post_type", "post_title", "post_content", "post_excerpt"],
    ) {
        return Vec::new();
    }
    [
        ("post_excerpt", ORDERS),
        ("post_title", FORMS),
        ("post_content", FORMS),
    ]
    .into_iter()
    .map(|(column, types)| Suggestion {
        rule: rule_for(table, column, Mask::Text, "post_type", keys(types)),
        confidence: Confidence::Sure,
    })
    .collect()
}

fn has_columns(table: &Table, names: &[&str]) -> bool {
    let has = |name: &&str| table.columns.iter().any(|c| c.name == **name);
    names.iter().all(has)
}

fn keys(list: &str) -> Vec<String> {
    list.split(", ").map(str::to_owned).collect()
}

/// The keys under which `WordPress`, its shop and others keep something about
/// a person: as they are, and for billing and shipping.
const PERSONAL_KEYS: &[(Mask, &str)] = &[
    (Mask::FirstName, "first_name"),
    (Mask::LastName, "last_name"),
    (Mask::Company, "company"),
    (Mask::Address, "address, address_1, address_2"),
    (Mask::City, "city"),
    (Mask::Postcode, "postcode, zip"),
    (Mask::Phone, "phone, mobile, telefono, cellulare"),
    (Mask::Email, "email, pec"),
    (
        Mask::TaxId,
        "vat, vat_number, vat_id, piva, partita_iva, cf, codice_fiscale, iban",
    ),
];

/// Those that are written in one way only.
const OTHER_KEYS: &[(Mask, &str)] = &[
    (Mask::FirstName, "Payer first name"),
    (Mask::LastName, "Payer last name"),
    (Mask::Email, "Payer PayPal address, paypal_email"),
    (Mask::Name, "nickname, full_name, display_name"),
    (
        Mask::Birthday,
        "birthday, birth_date, date_of_birth, data_nascita",
    ),
    (Mask::Ip, "_customer_ip_address, signup_ip, last_login_ip"),
    (
        Mask::Text,
        "description, session_tokens, community-events-location, _customer_user_agent, \
         _billing_address_index, _shipping_address_index",
    ),
];

/// The settings that open something elsewhere, or that say where to write to.
const SETTING_KEYS: &[(Mask, &str)] = &[
    (
        Mask::Email,
        "admin_email, new_admin_email, contact_email, company_email, support_email, \
         mail_from_address, mailserver_login",
    ),
    (
        Mask::Token,
        "mail_password, smtp_password, smtp_pass, mailserver_pass, api_key, api_secret, \
         secret_key, stripe_secret, stripe_secret_key, stripe_webhook_secret, paypal_secret",
    ),
    (
        Mask::Text,
        "woocommerce_stripe_settings, woocommerce_paypal_settings, woocommerce-ppcp-settings, \
         wp_mail_smtp",
    ),
];

/// The suggestions for a table that keeps a key and a value in each row.
fn by_key(table: &Table) -> Vec<Suggestion> {
    let pairs = [
        ("meta_key", "meta_value"),
        ("option_name", "option_value"),
        ("key", "value"),
        ("name", "value"),
        ("name", "payload"),
        ("chiave", "valore"),
    ];
    let mut pairs = pairs.into_iter();
    let Some((key, value)) = pairs.find(|(key, value)| has_columns(table, &[key, value])) else {
        return Vec::new();
    };
    let name = Name::new(&table.name);
    let mut found: Vec<(Mask, Vec<String>)> = Vec::new();
    let confidence = if name.is_about("option, setting, config, configuration, impostazioni") {
        found.extend(SETTING_KEYS.iter().map(|(mask, list)| (*mask, keys(list))));
        Confidence::Maybe
    } else if (key == "meta_key" || name.is_about("meta, usermeta, field"))
        && !name.has("comment, commentmeta, term, termmeta")
    {
        for (mask, list) in PERSONAL_KEYS {
            let all = ["", "billing_", "shipping_", "_billing_", "_shipping_"]
                .iter()
                .flat_map(|before| list.split(", ").map(move |key| format!("{before}{key}")));
            found.push((*mask, all.collect()));
        }
        for (mask, list) in OTHER_KEYS {
            match found.iter_mut().find(|(known, _)| known == mask) {
                Some((_, all)) => all.extend(keys(list)),
                None => found.push((*mask, keys(list))),
            }
        }
        Confidence::Sure
    } else {
        // A cache, or what describes a comment or a category.
        return Vec::new();
    };
    let suggestion = |(mask, keys)| Suggestion {
        rule: rule_for(table, value, mask, key, keys),
        confidence,
    };
    found.into_iter().map(suggestion).collect()
}

const SIGNED_IN: &str = "Who is signed in, and what would open their accounts.";
const CACHE: &str = "A cache. It fills up again by itself.";
const QUEUE: &str = "Work that waits in a queue. Here it would run a second time.";
const WATCHED: &str = "What was recorded while the site ran, with what people sent to it.";
const HISTORY: &str = "A history, with the values as they were.";
const MAIL: &str = "The mail that was sent, word for word.";

/// The tables to leave empty: how their names end, the columns of which they
/// then need one where the name alone is not enough, and why.
const LEFT_OUT: &[(&str, &[&str], &str)] = &[
    (
        "session, sessions",
        &["payload", "last_activity", "session_value", "sess_data"],
        SIGNED_IN,
    ),
    (
        "password resets, password reset tokens, personal access tokens, oauth access tokens, \
         oauth refresh tokens, oauth auth codes, oauth device codes",
        &[],
        SIGNED_IN,
    ),
    (
        "cache, cache locks",
        &["expiration", "expires", "expire"],
        CACHE,
    ),
    (
        "jobs, failed jobs, job batches",
        &["payload", "total_jobs"],
        QUEUE,
    ),
    (
        "audits, audit log, audit logs, activity log, activity logs, authentication log, \
         login attempts, login history",
        &[],
        HISTORY,
    ),
    (
        "webhook calls, webhook logs, api logs, request logs, http logs",
        &[],
        WATCHED,
    ),
    (
        "email log, email logs, emails log, mail log, mail logs, mail logging, sent emails",
        &[],
        MAIL,
    ),
];

/// Why a table is best left without its rows.
fn left_out(table: &Table) -> Option<&'static str> {
    let name = Name::new(&table.name);
    if name.has("telescope") || name.spaced.starts_with(" pulse ") {
        return Some(WATCHED);
    }
    if name.has("actionscheduler") {
        return Some(QUEUE);
    }
    LEFT_OUT.iter().find_map(|(ends, needed, why)| {
        let fits = needed.is_empty() || needed.iter().any(|one| has_columns(table, &[one]));
        (fits && name.ends(ends)).then_some(*why)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::{ForeignKey, Index};
    use Dialect::{Mysql, Postgres};

    /// A table from `name type, …`. A `!` after the type says NOT NULL, and a
    /// `*` in front of the name that it is the primary key.
    fn table(name: &str, columns: &str) -> Table {
        let mut table = Table {
            schema: String::new(),
            name: name.into(),
            kind: TableKind::Table,
            columns: Vec::new(),
            key: Key::None,
            indexes: Vec::new(),
            foreign_keys: Vec::new(),
            referenced_by: Vec::new(),
            triggers: Vec::new(),
            checks: Vec::new(),
        };
        for column in columns.split(", ") {
            let (column, nullable) = match column.strip_suffix('!') {
                Some(column) => (column, false),
                None => (column, true),
            };
            let (name, type_name) = column.split_once(' ').unwrap_or((column, "varchar(255)"));
            let plain = name.trim_start_matches('*');
            if plain != name {
                table.indexes.push(Index {
                    name: "PRIMARY".into(),
                    columns: vec![plain.into()],
                    unique: true,
                    primary: true,
                    method: String::new(),
                    condition: None,
                });
            }
            table.columns.push(TableColumn {
                name: plain.into(),
                type_name: type_name.into(),
                kind: Kind::of_type(type_name),
                nullable: nullable && plain == name,
                ..TableColumn::default()
            });
        }
        table
    }

    /// The suggestions in short: `column mask`, with a `?` for a maybe.
    fn short(table: &Table) -> Vec<String> {
        suggest_masks(Mysql, std::slice::from_ref(table))
            .into_iter()
            .map(|s| {
                let mask = serde_json::to_value(s.rule.mask).unwrap();
                let sure = s.confidence == Confidence::Sure;
                let doubt = if sure { "" } else { "?" };
                let when = s.rule.in_values.first();
                let when = when.map_or(String::new(), |v| format!("[{v}]"));
                format!("{}{when} {}{doubt}", s.rule.column, mask.as_str().unwrap())
            })
            .collect()
    }

    #[test]
    fn people_are_found() {
        for (name, columns, expected) in [
            (
                "users",
                "*id bigint, name!, email!, email_verified_at timestamp, password!, \
                 remember_token varchar(100), two_factor_secret text, \
                 two_factor_recovery_codes text, two_factor_confirmed_at timestamp, \
                 api_token varchar(80), locale, is_mobile tinyint(1), created_at timestamp",
                "name name, email email, password password, remember_token null, \
                 two_factor_secret null, two_factor_recovery_codes null, api_token token",
            ),
            (
                "customers",
                "*id bigint, firstName, lastName, phoneNumber varchar(20), birthdate date, \
                 notes text, vat_number, company, stripe_id, group_id bigint, state",
                "firstName first_name, lastName last_name, phoneNumber phone, birthdate birthday, \
                 notes text?, vat_number tax_id, company company",
            ),
            (
                "clienti",
                "*id int, nome, cognome, codice_fiscale char(16), partita_iva, pec, telefono_casa, \
                 cellulare bigint, indirizzo, città, cap char(5), provincia, data_di_nascita date, \
                 ragione_sociale, iban varchar(34)",
                "nome first_name, cognome last_name, codice_fiscale tax_id, partita_iva tax_id, \
                 pec email, telefono_casa phone, cellulare null, indirizzo address, città city, \
                 cap postcode, data_di_nascita birthday, ragione_sociale company, iban tax_id",
            ),
            (
                "addresses",
                "*id int, user_id bigint, line1, line_2, city, zip, country, lat decimal(10,7), phone",
                "line1 address, line_2 address, city city, zip postcode, lat null?, phone phone",
            ),
            (
                "orders",
                "*id int, status, total decimal(8,2), vat decimal(8,2), tax_id bigint, \
                 billing_address json, ip_address varchar(45), user_agent text, customer_note text",
                "billing_address text, ip_address ip, user_agent text?, customer_note text?",
            ),
            (
                "newsletter",
                "*id int, name, email, source",
                "name name?, email email",
            ),
            (
                "wp_users",
                "*ID bigint, user_login varchar(60)!, user_pass varchar(255)!, \
                 user_nicename varchar(50)!, user_email varchar(100)!, user_url varchar(100)!, \
                 user_registered datetime, user_activation_key varchar(255)!, user_status int, \
                 display_name varchar(250)!",
                "user_login email?, user_pass password, user_nicename token?, user_email email, \
                 user_url empty?, user_activation_key token, display_name name",
            ),
            (
                "wp_comments",
                "*comment_ID bigint, comment_author tinytext, comment_author_email, \
                 comment_author_url, comment_author_IP, comment_date datetime, \
                 comment_content text, comment_agent, comment_type, user_id bigint",
                "comment_author name, comment_author_email email, comment_author_url empty?, \
                 comment_author_IP ip, comment_content text?, comment_agent text?",
            ),
            (
                "wp_wc_customer_lookup",
                "*customer_id bigint, username varchar(60)!, first_name!, last_name!, email, \
                 postcode varchar(20), city, state",
                "username email?, first_name first_name, last_name last_name, email email, \
                 postcode postcode, city city",
            ),
            // An md5 is too short to take the hash of a password.
            ("users", "*id int, pass char(32)", "pass token"),
        ] {
            let expected: Vec<&str> = expected.split(", ").collect();
            assert_eq!(short(&table(name, columns)), expected, "{name}");
        }
    }

    #[test]
    fn things_are_no_people() {
        for (name, columns) in [
            (
                "products",
                "*id int, name, description text, price decimal(8,2), image_url, city_id int",
            ),
            ("roles", "*id int, name, guard_name"),
            ("migrations", "*id int, migration, batch int"),
            ("categories", "*id int, name, slug, parent_id int"),
            (
                "countries",
                "*code char(2), name, phone_prefix, phone_country_code",
            ),
            ("user_groups", "*id int, name"),
            (
                "oauth_clients",
                "*id int, name, redirect text, personal_access_client tinyint(1)",
            ),
            ("taxes", "*id int, name, rate decimal(5,2), vat int"),
            (
                "devices",
                "*id int, token_type, phone_model, email_template, address_type",
            ),
            ("cache", "*key, value mediumtext, expiration int"),
            ("flags", "*id int, name, phone enum('a','b')"),
        ] {
            let mut table = table(name, columns);
            for column in &mut table.columns {
                if column.type_name.starts_with("enum") {
                    column.options = vec!["a".into(), "b".into()];
                }
            }
            assert_eq!(short(&table), Vec::<String>::new(), "{name}");
        }
    }

    #[test]
    fn keys_and_values_get_a_rule_for_each_kind() {
        let meta = "*umeta_id bigint, user_id bigint, meta_key, meta_value longtext";
        let found = suggest_masks(Mysql, &[table("wp_usermeta", meta)]);
        let of = |key: &str| {
            let mut rules = found.iter().map(|s| &s.rule);
            let rule = rules.find(|r| r.in_values.iter().any(|v| v == key));
            rule.map(|r| r.mask)
        };
        for (key, mask) in [
            ("first_name", Some(Mask::FirstName)),
            ("billing_email", Some(Mask::Email)),
            ("_shipping_address_1", Some(Mask::Address)),
            ("_customer_ip_address", Some(Mask::Ip)),
            ("session_tokens", Some(Mask::Text)),
            ("wp_capabilities", None),
        ] {
            assert_eq!(of(key), mask, "{key}");
        }
        for s in &found {
            assert_eq!(s.rule.where_column.as_deref(), Some("meta_key"));
            assert_eq!(s.rule.column, "meta_value");
        }
        for (name, columns, count) in [
            (
                "wp_termmeta",
                "*meta_id int, meta_key, meta_value longtext",
                0,
            ),
            (
                "wp_options",
                "*option_id int, option_name, option_value longtext!",
                3,
            ),
            ("settings", "*id int, key, value text", 3),
            ("coupons", "*id int, name, value decimal(8,2)", 0),
            (
                "wp_posts",
                "*ID int, post_type, post_title, post_content, post_excerpt",
                3,
            ),
        ] {
            assert_eq!(short(&table(name, columns)).len(), count, "{name}");
        }
        // All of them work together.
        let rules = found.into_iter().map(|s| s.rule).collect();
        assert!(Masks::new(rules)
            .of(Mysql, &table("wp_usermeta", meta))
            .is_ok());
    }

    #[test]
    fn what_cannot_be_done_is_told() {
        let people = table("people", "*email, name, tax_id char(26)");
        let (can, cannot) = guesses(Postgres, &[people]);
        assert_eq!(can.len(), 2);
        assert_eq!(cannot.len(), 1);
        assert_eq!(cannot[0].column, "email");
        assert!(cannot[0].reason.contains("Leave out the rows of people"));
    }

    #[test]
    fn what_is_of_no_use_is_left_out() {
        let tables = [
            (
                "sessions",
                "*id, user_id bigint, ip_address, payload text, last_activity int",
            ),
            ("cache", "*key, value text, expiration int"),
            ("jobs", "*id int, queue, payload text"),
            ("password_reset_tokens", "*email, token"),
            (
                "personal_access_tokens",
                "*id int, tokenable_type, token varchar(64)",
            ),
            ("telescope_entries", "*sequence int, uuid, content text"),
            ("pulse_values", "*id int, key text, value text"),
            ("wp_actionscheduler_actions", "*action_id int, hook, args"),
            (
                "wp_woocommerce_sessions",
                "*session_id int, session_key, session_value longtext",
            ),
            ("activity_log", "*id int, properties json"),
            // A course has sessions, and a job board has jobs.
            (
                "course_sessions",
                "*id int, course_id int, starts_at datetime",
            ),
            ("jobs", "*id int, title, salary int"),
            ("migrations", "*id int, migration"),
            ("users", "*id int, name"),
        ]
        .map(|(name, columns)| table(name, columns));
        let skip = suggest_skips(&tables);
        let names: Vec<&str> = skip.iter().map(|s| s.table.as_str()).collect();
        assert_eq!(names.len(), 10);
        assert_eq!(names.last(), Some(&"activity_log"));

        // Not one that others point to.
        let mut log = table("activity_log", "*id int, properties json");
        log.referenced_by.push(ForeignKey {
            name: String::new(),
            schema: String::new(),
            table: "approvals".into(),
            columns: vec!["activity_id".into()],
            to_schema: String::new(),
            to_table: "activity_log".into(),
            to_columns: vec!["id".into()],
            on_update: String::new(),
            on_delete: String::new(),
        });
        assert!(suggest_skips(&[log]).is_empty());
    }

    #[test]
    fn only_what_may_have_something_is_described() {
        let names = |table: &str, columns: &str| Names {
            schema: String::new(),
            table: table.into(),
            columns: columns.split(", ").map(str::to_owned).collect(),
        };
        for (table, columns, look) in [
            ("users", "id, name, email", true),
            ("wp_usermeta", "umeta_id, meta_key, meta_value", true),
            ("jobs", "id, queue, payload", true),
            ("products", "id, name, price", false),
        ] {
            assert_eq!(is_worth_a_look(&names(table, columns)), look, "{table}");
        }
    }
}
