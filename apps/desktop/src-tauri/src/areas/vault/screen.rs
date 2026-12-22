//! Tells when the computer's screen locks, so the vault can lock with it.
//! Sleep needs no help from the system: see `cipi_vault::Watch`.

/// Calls `locked` every time the screen locks. Where the system has no way to
/// say so it is never called, and the vault still locks when idle.
#[cfg(target_os = "linux")]
pub fn watch(locked: impl Fn() + Send + 'static) {
    std::thread::spawn(move || {
        if let Err(error) = listen(&locked) {
            tracing::info!("the vault cannot hear the screen lock: {error}");
        }
    });
}

/// The desktops agree on the signal and not on the interface's name, so it is
/// matched by the signal.
#[cfg(target_os = "linux")]
fn listen(locked: &dyn Fn()) -> Result<(), zbus::Error> {
    use zbus::blocking::{Connection, MessageIterator};
    use zbus::message::Type;

    let rule = zbus::MatchRule::builder()
        .msg_type(Type::Signal)
        .member("ActiveChanged")?
        .build();
    let bus = Connection::session()?;
    for message in MessageIterator::for_match_rule(rule, &bus, None)? {
        let message = message?;
        let from_screen_saver = message
            .header()
            .interface()
            .is_some_and(|name| name.ends_with(".ScreenSaver"));
        if from_screen_saver && message.body().deserialize::<bool>().unwrap_or(false) {
            locked();
        }
    }
    Ok(())
}

/// The notification is not in AppKit's headers, but every password manager
/// relies on it, and nothing else says that the screen is locked.
#[cfg(target_os = "macos")]
pub fn watch(locked: impl Fn() + Send + 'static) {
    use std::ptr::NonNull;

    use block2::RcBlock;
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2_foundation::NSString;

    let Some(class) = AnyClass::get(c"NSDistributedNotificationCenter") else {
        return;
    };
    // SAFETY: `+defaultCenter` is a class getter that returns the shared,
    // non-null center.
    let center: Retained<AnyObject> = unsafe { msg_send![class, defaultCenter] };
    let block = RcBlock::new(move |_: NonNull<AnyObject>| locked());
    let name = NSString::from_str("com.apple.screenIsLocked");
    // SAFETY: the standard `-addObserverForName:object:queue:usingBlock:`; nil
    // for `object` and `queue` hears every post on the thread that posts it.
    let token: Option<Retained<AnyObject>> = unsafe {
        msg_send![
            &center,
            addObserverForName: &*name,
            object: None::<&AnyObject>,
            queue: None::<&AnyObject>,
            usingBlock: &*block,
        ]
    };
    if let Some(token) = token {
        std::mem::forget(token);
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn watch(_locked: impl Fn() + Send + 'static) {}
