//! What protects an open vault from whoever comes by later: it locks itself,
//! and copied secrets do not stay on the clipboard. The clock and the
//! clipboard are the caller's.

use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use crate::model::Settings;

/// The computer slept if the time of day went on this much longer than the
/// time it was awake. Less than that is a clock being set right.
const ASLEEP: u64 = 45;

/// Decides when an open vault should lock. The caller looks in every few
/// seconds.
#[derive(Debug, Clone, Copy, Default)]
pub struct Watch {
    used_at: u64,
    /// The time of day and the time awake at the last look.
    looked_at: Option<(u64, u64)>,
}

impl Watch {
    /// Notes that someone is using the app, `now` in Unix seconds.
    pub fn used(&mut self, now: u64) {
        self.used_at = now;
    }

    /// Whether it is time to lock. `awake` is a count of seconds that stops
    /// while the computer sleeps; next to `now` it tells sleep from an app the
    /// system lets run only now and then.
    pub fn should_lock(&mut self, now: u64, awake: u64, settings: &Settings) -> bool {
        let slept = self.looked_at.is_some_and(|(then, awake_then)| {
            let asleep = now
                .saturating_sub(then)
                .saturating_sub(awake.saturating_sub(awake_then));
            asleep > ASLEEP
        });
        self.looked_at = Some((now, awake));
        if self.used_at == 0 || self.used_at > now {
            self.used_at = now;
        }
        let idle = now - self.used_at;
        let limit = u64::from(settings.lock_after_minutes) * 60;
        (slept && settings.lock_on_sleep) || (limit > 0 && idle >= limit)
    }
}

/// The system's clipboard.
pub trait Clipboard {
    /// Why it did not work.
    type Error;

    /// Puts text on it. A `secret` stays out of clipboard histories.
    fn put(&mut self, text: &str, secret: bool) -> Result<(), Self::Error>;

    /// The text on it, if there is any and it can be read.
    fn text(&mut self) -> Option<String>;

    /// Empties it.
    fn clear(&mut self) -> Result<(), Self::Error>;
}

/// A clipboard that forgets the secrets put on it.
#[derive(Debug)]
pub struct Copies<C> {
    clipboard: C,
    /// The secret on it, by its digest, and when to take it off.
    secret: Option<([u8; 32], u64)>,
}

impl<C: Clipboard> Copies<C> {
    /// Copies through `clipboard`.
    pub fn new(clipboard: C) -> Self {
        Self {
            clipboard,
            secret: None,
        }
    }

    /// Copies text anyone may see.
    pub fn copy(&mut self, text: &str) -> Result<(), C::Error> {
        self.clipboard.put(text, false)?;
        self.secret = None;
        Ok(())
    }

    /// Copies a secret, to be taken off at `until`; `None` leaves it.
    pub fn copy_secret(&mut self, text: &str, until: Option<u64>) -> Result<(), C::Error> {
        self.clipboard.put(text, true)?;
        self.secret = until.map(|until| (Sha256::digest(text.as_bytes()).into(), until));
        Ok(())
    }

    /// Takes the secret off if its time has come. Something else copied in the
    /// meantime is the user's and stays.
    pub fn tidy(&mut self, now: u64) {
        if self.secret.is_some_and(|(_, until)| now >= until) {
            self.forget();
        }
    }

    /// The text on it, whoever put it there.
    pub fn text(&mut self) -> Option<Zeroizing<String>> {
        self.clipboard.text().map(Zeroizing::new)
    }

    /// Empties it if what is on it is `this`. Anything else is the user's.
    pub fn clear_if(&mut self, this: impl Fn(&str) -> bool) -> Result<(), C::Error> {
        if self.text().is_some_and(|text| this(&text)) {
            self.clipboard.clear()?;
            self.secret = None;
        }
        Ok(())
    }

    /// Takes the secret off now, before the app closes.
    pub fn forget(&mut self) {
        let Some((digest, _)) = self.secret.take() else {
            return;
        };
        if self
            .text()
            .is_some_and(|text| <[u8; 32]>::from(Sha256::digest(text.as_bytes())) == digest)
        {
            let _ = self.clipboard.clear();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_locks_after_the_minutes_the_user_chose() {
        let settings = Settings {
            lock_after_minutes: 2,
            ..Settings::default()
        };
        let mut watch = Watch::default();
        assert!(!watch.should_lock(1000, 0, &settings), "the first look");
        assert!(!watch.should_lock(1030, 30, &settings));
        watch.used(1060);
        for now in (1060..1180).step_by(30) {
            assert!(!watch.should_lock(now, now - 1000, &settings), "{now}");
        }
        assert!(watch.should_lock(1180, 180, &settings));

        let never = Settings {
            lock_after_minutes: 0,
            ..settings
        };
        assert!(!watch.should_lock(1200, 200, &never));
    }

    #[test]
    fn it_locks_when_the_computer_slept_and_not_when_the_app_did() {
        let settings = Settings::default();
        let stay = Settings {
            lock_on_sleep: false,
            ..settings
        };
        for (now, awake, settings, expected) in [
            (1300, 5, settings, true),
            (1300, 300, settings, false),
            (1040, 5, settings, false),
            (1300, 5, stay, false),
        ] {
            let mut watch = Watch::default();
            watch.used(1000);
            assert!(!watch.should_lock(1000, 0, &settings));
            assert_eq!(
                watch.should_lock(now, awake, &settings),
                expected,
                "{now} {awake}"
            );
        }
    }

    #[test]
    fn a_clock_set_back_does_not_lock() {
        let settings = Settings::default();
        let mut watch = Watch::default();
        watch.used(5000);
        watch.should_lock(5000, 0, &settings);
        assert!(!watch.should_lock(1000, 10, &settings));
        assert!(!watch.should_lock(1010, 20, &settings));
    }

    #[derive(Default)]
    struct Fake {
        text: Option<String>,
        broken: bool,
    }

    impl Clipboard for Fake {
        type Error = ();

        fn put(&mut self, text: &str, _: bool) -> Result<(), ()> {
            if self.broken {
                return Err(());
            }
            self.text = Some(text.to_owned());
            Ok(())
        }

        fn text(&mut self) -> Option<String> {
            self.text.clone()
        }

        fn clear(&mut self) -> Result<(), ()> {
            self.text = None;
            Ok(())
        }
    }

    #[test]
    fn a_secret_leaves_the_clipboard_only_if_it_is_still_there() {
        let mut copies = Copies::new(Fake::default());
        assert!(copies.copy_secret("hunter2", Some(130)).is_ok());
        copies.tidy(129);
        assert_eq!(copies.clipboard.text.as_deref(), Some("hunter2"));
        copies.tidy(130);
        assert_eq!(copies.clipboard.text, None);

        assert!(copies.copy_secret("hunter2", Some(130)).is_ok());
        copies.clipboard.text = Some("a shopping list".into());
        copies.tidy(200);
        assert_eq!(copies.clipboard.text.as_deref(), Some("a shopping list"));

        assert!(copies.copy_secret("hunter2", Some(300)).is_ok());
        assert!(copies.copy("jo@example.com").is_ok());
        copies.tidy(400);
        assert_eq!(copies.clipboard.text.as_deref(), Some("jo@example.com"));
    }

    #[test]
    fn closing_takes_it_off_at_once_and_never_means_never() {
        let mut copies = Copies::new(Fake::default());
        assert!(copies.copy_secret("hunter2", Some(130)).is_ok());
        copies.forget();
        assert_eq!(copies.clipboard.text, None);
        assert!(copies.copy_secret("hunter2", None).is_ok());
        copies.tidy(u64::MAX);
        assert!(copies.clipboard.text.is_some());
    }

    #[test]
    fn a_copy_that_failed_is_not_watched() {
        let mut copies = Copies::new(Fake {
            broken: true,
            ..Fake::default()
        });
        assert!(copies.copy_secret("hunter2", Some(1)).is_err());
        assert!(copies.secret.is_none());
    }
}
