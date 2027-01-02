#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

use super::*;

const ROOT: &str = "/srv/shop";

fn parsed(text: &str) -> Vec<Entry> {
    parse(Whose::Of(Path::new(ROOT)), text, 0, None)
}

fn one(text: &str) -> Entry {
    let all = parsed(text);
    assert_eq!(all.len(), 1, "{all:#?}");
    all.into_iter().next().unwrap()
}

#[test]
fn laravel() {
    let text = r#"[2027-01-02 11:05:26] local.WARNING: about to fail {"a":1} 
[2027-01-02 11:05:26] local.ERROR: Payment refused for order 12 {"userId":3,"exception":"[object] (App\\Exceptions\\Refused(code: 0): Payment refused for order 12 at /srv/shop/vendor/pay/sdk/src/Client.php:18)
[stacktrace]
#0 /srv/shop/vendor/pay/sdk/src/Client.php(40): Pay\\Client->send('x')
#1 /srv/shop/app/Http/Controllers/OrderController.php(33): Pay\\Client->charge(12)
#2 [internal function]: {closure}()
#3 {main}
"} 
"#;
    let all = parsed(text);
    assert_eq!(all.len(), 2);
    assert_eq!(all[0].level, Level::Warning);
    assert_eq!(all[0].message, "about to fail");
    assert_eq!(all[0].context, r#"{"a":1}"#);
    assert_eq!(all[0].thrown, None);
    let bad = &all[1];
    assert_eq!(bad.channel, "local");
    assert_eq!(bad.message, "Payment refused for order 12");
    assert_eq!(bad.stack.len(), 2);
    assert_eq!(bad.stack[0].call, "Pay\\Client->send('x')");
    assert!(!bad.stack[0].ours && bad.stack[1].ours);
    let thrown = bad.thrown.as_ref().unwrap();
    assert_eq!(thrown.class, "App\\Exceptions\\Refused");
    // Thrown by a package: what matters is who called it.
    assert_eq!(
        (thrown.file.as_str(), thrown.line),
        ("app/Http/Controllers/OrderController.php", 33)
    );
    assert_eq!(bad.offset, 60);
}

#[test]
fn symfony() {
    let text = r#"[2027-01-02T11:07:23.653037+00:00] request.INFO: Matched route "app_x". {"route":"app_x"} []
[2027-01-02T11:07:23.657482+00:00] request.CRITICAL: Uncaught PHP Exception RuntimeException: "No courier for order 7" at X.php line 5 {"exception":"[object] (RuntimeException(code: 0): No courier for order 7 at /srv/shop/src/Controller/X.php:5)"} []
[2027-01-02T12:07:23.657482+02:00] messenger.ERROR: Nobody there [] []
"#;
    let all = parsed(text);
    assert_eq!(all.len(), 3);
    assert_eq!(all[0].at, Some(1_798_888_043_653));
    let thrown = all[1].thrown.as_ref().unwrap();
    assert_eq!(thrown.class, "RuntimeException");
    assert_eq!(thrown.message, "No courier for order 7");
    assert_eq!(
        (thrown.file.as_str(), thrown.line),
        ("src/Controller/X.php", 5)
    );
    assert_eq!(all[2].message, "Nobody there");
    assert_eq!(all[2].at, Some(1_798_884_443_657));
    assert_eq!(all[2].thrown.as_ref().unwrap().class, "");
}

#[test]
fn php_and_wordpress() {
    let text = "[02-Jan-2027 11:00:59 UTC] PHP Warning:  Undefined variable $a in /srv/shop/wp-content/themes/mine/functions.php on line 12
[02-Jan-2027 11:01:59 UTC] PHP Fatal error:  Uncaught TypeError: count(): Argument #1 must be of type Countable, null given in /srv/shop/wp-includes/load.php:40
Stack trace:
#0 /srv/shop/wp-content/plugins/my-plugin/main.php(7): wp_load()
#1 {main}
  thrown in /srv/shop/wp-includes/load.php on line 40
[02-Jan-2027 11:02:59 UTC] Cron reschedule event error for hook: wp_version_check
";
    let all = parsed(text);
    assert_eq!(all.len(), 3);
    assert_eq!(all[0].level, Level::Warning);
    assert_eq!(all[0].channel, "Warning");
    assert_eq!(all[0].thrown.as_ref().unwrap().line, 12);
    let fatal = all[1].thrown.as_ref().unwrap();
    assert_eq!(all[1].level, Level::Critical);
    assert_eq!(fatal.class, "TypeError");
    assert_eq!(
        (fatal.file.as_str(), fatal.line),
        ("wp-content/plugins/my-plugin/main.php", 7)
    );
    assert_eq!(all[2].level, Level::Error);
}

#[test]
fn the_other_frameworks_of_php() {
    let ci = one("CRITICAL - 2027-01-02 11:00:59 --> Undefined array key \"x\"\nin APPPATH/Controllers/Home.php on line 9.\n 1 APPPATH/x.php(9): y()\n");
    assert_eq!(
        (ci.level, ci.message.as_str()),
        (Level::Critical, "Undefined array key \"x\"")
    );
    let cake = one("2027-01-02 11:00:59 error: [Cake\\Http\\Exception\\NotFound] Not here in /srv/shop/src/A.php on line 5\nStack Trace:\n");
    assert_eq!(cake.level, Level::Error);
    assert_eq!(cake.thrown.unwrap().file, "src/A.php");
    let fpm = one("[02-Jan-2027 11:03:14] WARNING: [pool cipi-8.4] child 473 said into stderr\n");
    assert_eq!(fpm.level, Level::Warning);
}

#[test]
fn node() {
    let text = r#"{"level":30,"time":1798888043653,"msg":"listening","port":3000}
{"level":50,"time":1798888043999,"msg":"failed","err":{"type":"TypeError","message":"x is not a function","stack":"TypeError: x is not a function\n    at pay (/srv/shop/src/pay.js:10:5)\n    at run (node:internal/x:1:2)"}}
"#;
    let all = parsed(text);
    assert_eq!(
        (all[0].message.as_str(), all[0].at),
        ("listening", Some(1_798_888_043_653))
    );
    assert_eq!(all[1].level, Level::Error);
    assert_eq!(all[1].stack[0].file, "src/pay.js");
    assert_eq!(all[1].thrown.as_ref().unwrap().line, 10);

    // Without a date anywhere, a line is an entry, and a stack is of its own.
    let plain = parsed("ready on 3000\nTypeError: x is not a function\n    at pay (/srv/shop/src/pay.js:10:5)\n    at node:internal/main:1:2\n");
    assert_eq!(plain.len(), 2);
    let thrown = plain[1].thrown.as_ref().unwrap();
    assert_eq!(
        (thrown.class.as_str(), thrown.file.as_str()),
        ("TypeError", "src/pay.js")
    );
}

#[test]
fn go_rust_and_python() {
    let go = one("time=2027-01-02T11:00:59.123Z level=ERROR msg=\"no courier\" order=7\n");
    assert_eq!(
        (go.level, go.message.as_str()),
        (Level::Error, "no courier")
    );
    let std = one("2027/01/02 11:00:59 listening on :8080\n");
    assert_eq!(
        (std.level, std.message.as_str()),
        (Level::Info, "listening on :8080")
    );
    let rust = one("2027-01-02T11:00:59.123456Z  WARN shop::pay: slow answer ms=900\n");
    assert_eq!(
        (rust.level, rust.channel.as_str(), rust.message.as_str()),
        (Level::Warning, "shop::pay", "slow answer ms=900")
    );
    let python = one("2027-01-02 11:00:59,123 ERROR django.request: Internal Server Error\nTraceback (most recent call last):\n  File \"/srv/shop/.venv/site-packages/django/x.py\", line 5, in inner\n  File \"/srv/shop/shop/views.py\", line 33, in pay\n    charge()\nValueError: no courier\n");
    let thrown = python.thrown.unwrap();
    assert_eq!(
        (
            thrown.class.as_str(),
            thrown.message.as_str(),
            thrown.file.as_str()
        ),
        ("ValueError", "no courier", "shop/views.py")
    );
    let panic = one("thread 'main' panicked at src/main.rs:10:5:\nno courier\n");
    assert_eq!(panic.thrown.unwrap().file, "src/main.rs");
}

#[test]
fn a_time_without_a_zone_is_set_right_by_the_file() {
    let text = "[2027-01-02 12:07:23] local.INFO: one\n[2027-01-02 12:07:25] local.INFO: two\n";
    let written = 1_798_888_045_200; // 11:07:25 of Greenwich.
    let all = parse(Whose::Of(Path::new(ROOT)), text, 0, Some(written));
    assert_eq!(all[1].at, Some(1_798_888_045_000));
    assert_eq!(all[0].at, Some(1_798_888_043_000));
}

#[test]
fn reads_the_end_and_then_what_is_before() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.log");
    let line = |i: usize| {
        format!(
            "[2027-01-02 11:00:{:02}] local.INFO: entry {i:03}\n",
            i % 60
        )
    };
    let text: String = (0..100).map(line).collect();
    std::fs::write(&path, &text).unwrap();
    let last = read(Whose::Of(dir.path()), &path, None, 1_000).unwrap();
    assert_eq!(last.entries[0].message, "entry 099");
    assert!(last.entries.len() > 10 && last.entries.len() < 30);
    let mut seen = last.entries.len();
    let mut before = last.from;
    while before > 0 {
        let page = read(Whose::Of(dir.path()), &path, Some(before), 1_000).unwrap();
        assert!(!page.entries.is_empty() && page.from < before);
        assert_eq!(page.to, before);
        seen += page.entries.len();
        before = page.from;
    }
    assert_eq!(seen, 100);
}

#[test]
fn an_endless_line_is_cut() {
    let long = one(&format!(
        "[2027-01-02 11:00:00] local.INFO: {}\n",
        "é".repeat(50_000)
    ));
    assert!(long.message.len() <= MESSAGE + 4 && long.message.ends_with('…'));
    assert!(parsed("").is_empty());
    assert!(parsed("\n\n").is_empty());
}

#[test]
fn the_log_of_php_is_of_every_site() {
    let said = |child: u32, text: &str| {
        format!("[02-Jan-2027 11:13:32] WARNING: [pool cipi-8.4] child {child} said into stderr: \"{text}\"\n")
    };
    let text = [
        "[02-Jan-2027 11:03:14] NOTICE: ready to handle connections\n".to_owned(),
        said(4, "NOTICE: PHP message: a note of mine"),
        said(4, "PHP message: PHP Fatal error:  Uncaught InvalidArgumentException: No amount for order 7 in /srv/shop/vendor/x/Pay.php:3"),
        said(4, "Stack trace:"),
        said(4, "#0 /srv/shop/index.php(5): pay(7)"),
        said(4, "#1 {main}"),
        said(5, "NOTICE: PHP message: [warning] Not here, in /srv/shopping/a.php"),
    ]
    .concat();
    let sites = vec![
        ("shop".to_owned(), PathBuf::from("/srv/shop")),
        ("other".to_owned(), PathBuf::from("/srv/other")),
    ];
    let all = parse(Whose::Shared(&sites), &text, 0, None);
    assert_eq!(all.len(), 4, "{all:#?}");
    assert_eq!(
        (all[1].site.as_deref(), all[1].message.as_str()),
        (None, "a note of mine")
    );
    let bad = &all[2];
    assert_eq!(
        (bad.site.as_deref(), bad.level),
        (Some("shop"), Level::Critical)
    );
    let thrown = bad.thrown.as_ref().unwrap();
    assert_eq!(thrown.class, "InvalidArgumentException");
    assert_eq!(thrown.message, "No amount for order 7");
    assert_eq!((thrown.file.as_str(), thrown.line), ("index.php", 5));
    // Another folder whose name starts the same is not the site.
    assert_eq!(
        (all[3].site.as_deref(), all[3].level),
        (None, Level::Warning)
    );
    let end: u64 = all[3].offset;
    assert!(text[usize::try_from(end).unwrap()..].contains("Not here"));
}
