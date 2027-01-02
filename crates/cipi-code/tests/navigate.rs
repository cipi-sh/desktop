//! From a name to where it is from, and back.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    missing_docs
)]
mod site;

use cipi_code::ask::{Branch, How};
use site::{shop, write, Site};

/// Where a name is defined: the path and the line.
fn goes(site: &mut Site, path: &str, piece: &str) -> Vec<String> {
    let (line, column) = site.at(path, piece);
    let about = site.project.about(path, line, column).unwrap_or_default();
    about
        .spots
        .iter()
        .map(|s| format!("{}:{}", s.path, s.line))
        .collect()
}
/// Who uses it: the path and the line, with a `?` when nobody is sure.
fn used(site: &mut Site, path: &str, piece: &str) -> Vec<String> {
    let (line, column) = site.at(path, piece);
    let uses = site.project.uses(path, line, column).unwrap_or_default();
    uses.uses
        .iter()
        .filter(|u| u.how != How::Defined)
        .map(|u| {
            format!(
                "{}:{}{}",
                u.spot.path,
                u.spot.line,
                if u.sure { "" } else { "?" }
            )
        })
        .collect()
}
fn names(all: &[Branch]) -> Vec<&str> {
    all.iter().map(|b| b.name.as_str()).collect()
}

#[test]
fn php_goes_where_things_are() {
    let mut site = shop();
    let cashier = "app/Services/Cashier.php";
    for (piece, to) in [
        ("pay(Pay|able", "app/Contracts/Payable.php:5"),
        ("use App\\Models\\Or|der;", "app/Models/Order.php:8"),
        ("private Or|der", "app/Models/Order.php:8"),
        ("$what->to|tal()", "app/Contracts/Payable.php:8"),
        ("$this->or|der->", "app/Services/Cashier.php:10"),
        ("order->to|tal()", "app/Models/Order.php:13"),
        ("return $su|m", "app/Services/Cashier.php:14"),
    ] {
        assert_eq!(goes(&mut site, cashier, piece), [to], "{piece}");
    }
    assert_eq!(
        goes(&mut site, "app/Models/Order.php", "extends Mo|del"),
        ["vendor/laravel/Database/Eloquent/Model.php:3"]
    );
    assert_eq!(
        goes(&mut site, "app/Http/OrderController.php", "'orders.sh|ow'"),
        ["resources/views/orders/show.blade.php:1"]
    );
    assert_eq!(
        goes(&mut site, "routes/web.php", "Order|Controller::class"),
        ["app/Http/OrderController.php:7"]
    );
    assert_eq!(
        goes(&mut site, "routes/web.php", ", 'sh|ow'])"),
        ["app/Http/OrderController.php:9"]
    );
    assert_eq!(
        goes(
            &mut site,
            "resources/views/orders/show.blade.php",
            "$order->to|tal()"
        ),
        ["app/Models/Order.php:13"]
    );
}

#[test]
fn laravel_is_known_by_its_names() {
    let mut site = shop();
    write(
        &site.top,
        "config/shop.php",
        "<?php\nreturn [\n    'tax' => ['rate' => 22],\n];\n",
    );
    write(&site.top, "resources/views/home.blade.php", "@extends('orders.show')\n<x-card />\n<a href=\"{{ route('orders.show', 1) }}\">{{ config('shop.tax.rate') }}</a>\n");
    write(&site.top, "app/Jobs/Job.php", "<?php\nnamespace App\\Jobs;\nuse App\\Models\\Order;\nclass Job { function handle(Order $order) { Order::paid()->first()->total(); $order->full_name; } }\n");
    let home = "resources/views/home.blade.php";
    assert_eq!(
        goes(&mut site, home, "@extends('orders.sh|ow')"),
        ["resources/views/orders/show.blade.php:1"]
    );
    assert_eq!(
        goes(&mut site, home, "<x-ca|rd"),
        ["resources/views/components/card.blade.php:1"]
    );
    assert_eq!(
        goes(&mut site, home, "route('orders.sh|ow'"),
        ["routes/web.php:2"]
    );
    assert_eq!(
        goes(&mut site, home, "'shop.tax.ra|te'"),
        ["config/shop.php:3"]
    );
    let job = "app/Jobs/Job.php";
    assert_eq!(
        goes(&mut site, job, "::pa|id()"),
        ["app/Models/Order.php:18"]
    );
    assert_eq!(
        goes(&mut site, job, "first()->to|tal()"),
        ["app/Models/Order.php:13"]
    );
    assert_eq!(
        goes(&mut site, job, "->full_|name"),
        ["app/Models/Order.php:24"]
    );
    assert_eq!(
        used(&mut site, "app/Models/Order.php", "function scope|Paid"),
        ["app/Jobs/Job.php:4"]
    );
}

#[test]
fn php_says_who_uses_what() {
    let mut site = shop();
    let all = used(&mut site, "app/Contracts/Payable.php", "function to|tal");
    for place in [
        "app/Models/Order.php:13",
        "app/Models/Invoice.php:9",
        "app/Services/Cashier.php:14",
        "resources/views/orders/show.blade.php:1",
    ] {
        assert!(all.contains(&place.to_owned()), "no {place} in {all:?}");
    }
    let all = used(&mut site, "app/Models/Order.php", "class Or|der");
    for place in [
        "app/Services/Cashier.php:6",
        "app/Services/Cashier.php:10",
        "app/Http/OrderController.php:5",
        "app/Http/OrderController.php:9",
    ] {
        assert!(all.contains(&place.to_owned()), "no {place} in {all:?}");
    }
    assert!(
        all.iter()
            .all(|p| !p.starts_with("app/Http/OrderController.php:7")),
        "{all:?}"
    );
}

#[test]
fn php_says_who_comes_from_what() {
    let mut site = shop();
    let (line, column) = site.at("app/Contracts/Payable.php", "interface Pay|able");
    let tree = site
        .project
        .tree("app/Contracts/Payable.php", line, column)
        .unwrap();
    assert_eq!(names(&tree.below), ["Invoice", "Order"]);
    let (line, column) = site.at("app/Models/Order.php", "class Or|der");
    let tree = site
        .project
        .tree("app/Models/Order.php", line, column)
        .unwrap();
    assert_eq!(names(&tree.above), ["Model", "Payable"]);
    let (line, column) = site.at("app/Contracts/Payable.php", "function to|tal");
    let found = site
        .project
        .implementations("app/Contracts/Payable.php", line, column);
    let found: Vec<&str> = found.iter().map(|s| s.path.as_str()).collect();
    assert_eq!(found, ["app/Models/Invoice.php", "app/Models/Order.php"]);
    let outline = site.project.outline("app/Models/Order.php");
    let total = outline.iter().find(|l| l.spot.name == "total").unwrap();
    assert!(total.above && total.depth == 1);
    let symbols = site.project.symbols("ordcon", 10);
    assert_eq!(symbols[0].name, "OrderController");
}

#[test]
fn rust_is_followed() {
    let mut site = Site::new(&[
        ("Cargo.toml", "[package]\nname = \"shop\"\n"),
        ("src/main.rs", "mod till;\nmod paid;\nuse crate::till::{Till, open as start};\nuse paid::Paid;\n\nfn main() {\n    let till = Till::new(2);\n    till.sum();\n    start().pay();\n    let one = till.many;\n    println!(\"{}\", one);\n}\n"),
        ("src/till.rs", "use crate::paid::Paid;\npub struct Till { pub many: u32 }\nimpl Till {\n    pub fn new(many: u32) -> Self { Self { many } }\n    pub fn sum(&self) -> u32 { self.many }\n}\nimpl Paid for Till {\n    fn pay(&self) {}\n}\npub fn open() -> Till { Till::new(1) }\n"),
        ("src/paid/mod.rs", "pub trait Paid {\n    fn pay(&self);\n}\n"),
    ]);
    let main = "src/main.rs";
    for (piece, to) in [
        ("{Ti|ll, open", "src/till.rs:2"),
        ("Till::ne|w(2)", "src/till.rs:4"),
        ("till.su|m()", "src/till.rs:5"),
        ("sta|rt().pay()", "src/till.rs:10"),
        ("till.ma|ny", "src/till.rs:2"),
        ("Pai|d;", "src/paid/mod.rs:1"),
        (", on|e)", "src/main.rs:10"),
    ] {
        assert_eq!(goes(&mut site, main, piece), [to], "{piece}");
    }
    assert_eq!(goes(&mut site, main, "().pa|y()"), ["src/till.rs:8"]);
    let (line, column) = site.at("src/paid/mod.rs", "trait Pa|id");
    assert_eq!(
        names(
            &site
                .project
                .tree("src/paid/mod.rs", line, column)
                .unwrap()
                .below
        ),
        ["Till"]
    );
    let all = used(&mut site, "src/till.rs", "fn ne|w");
    assert_eq!(all, ["src/main.rs:7", "src/till.rs:10"]);
}

#[test]
fn go_is_followed() {
    let mut site = Site::new(&[
        ("go.mod", "module example.com/shop\n\ngo 1.22\n"),
        ("main.go", "package main\n\nimport (\n\t\"fmt\"\n\n\t\"example.com/shop/till\"\n)\n\nfunc main() {\n\tt := till.New(2)\n\tt.Sum()\n\tfmt.Println(t.Many)\n\tvar p till.Payer = t\n\tp.Pay()\n\thelp()\n}\n"),
        ("help.go", "package main\n\nfunc help() {}\n"),
        ("till/till.go", "package till\n\ntype Payer interface {\n\tPay()\n}\n\ntype Till struct {\n\tMany int\n}\n\nfunc New(many int) *Till { return &Till{Many: many} }\n\nfunc (t *Till) Sum() int { return t.Many }\nfunc (t *Till) Pay() {}\n"),
    ]);
    for (piece, to) in [
        ("till.Ne|w(2)", "till/till.go:11"),
        ("t.Su|m()", "till/till.go:13"),
        ("t.Ma|ny", "till/till.go:8"),
        ("till.Pay|er", "till/till.go:3"),
        ("p.Pa|y()", "till/till.go:4"),
        ("he|lp()", "help.go:3"),
    ] {
        assert_eq!(goes(&mut site, "main.go", piece), [to], "{piece}");
    }
    let (line, column) = site.at("till/till.go", "type Pay|er");
    assert_eq!(
        names(
            &site
                .project
                .tree("till/till.go", line, column)
                .unwrap()
                .below
        ),
        ["Till"]
    );
    assert_eq!(used(&mut site, "till/till.go", ") Su|m()"), ["main.go:11"]);
}

#[test]
fn javascript_is_followed() {
    let mut site = Site::new(&[
        ("package.json", "{}"),
        ("tsconfig.json", r#"{"compilerOptions":{"baseUrl":".","paths":{"@/*":["resources/js/*"]}}}"#),
        ("resources/js/lib/cart.ts", "export interface Line { price: number }\nexport class Cart {\n  lines: Line[] = [];\n  total(): number { return 1; }\n}\nexport const rate = 22;\nexport default function open(): Cart { return new Cart(); }\n"),
        ("resources/js/lib/index.ts", "export * from './cart';\n"),
        ("resources/js/Card.vue", "<template>\n  <b @click=\"go\">{{ title }}</b>\n</template>\n<script setup lang=\"ts\">\nimport { rate } from '@/lib/cart';\nconst title = rate;\nfunction go() {}\n</script>\n"),
        ("resources/js/Page.vue", "<script setup lang=\"ts\">\nimport Card from './Card.vue';\nimport open, { Cart } from '@/lib/cart';\nimport { rate } from '@/lib';\nconst cart: Cart = open();\ncart.total();\nopen().lines;\nrate;\n</script>\n<template>\n  <Card :a=\"cart\" />\n</template>\n"),
    ]);
    let page = "resources/js/Page.vue";
    for (piece, to) in [
        ("import Ca|rd", "resources/js/Card.vue:1"),
        ("import op|en", "resources/js/lib/cart.ts:7"),
        ("{ Ca|rt }", "resources/js/lib/cart.ts:2"),
        ("cart.to|tal()", "resources/js/lib/cart.ts:4"),
        ("open().li|nes", "resources/js/lib/cart.ts:3"),
        ("ra|te;\n</script>", "resources/js/lib/cart.ts:6"),
        ("<Ca|rd ", "resources/js/Card.vue:1"),
        (":a=\"ca|rt\"", "resources/js/Page.vue:5"),
    ] {
        assert_eq!(goes(&mut site, page, piece), [to], "{piece}");
    }
    assert_eq!(
        goes(&mut site, "resources/js/Card.vue", "@click=\"g|o\""),
        ["resources/js/Card.vue:7"]
    );
    let all = used(&mut site, "resources/js/lib/cart.ts", "const ra|te");
    assert!(
        all.contains(&"resources/js/Card.vue:6".to_owned())
            && all.contains(&"resources/js/Page.vue:8".to_owned()),
        "{all:?}"
    );
}

#[test]
fn python_ruby_and_java_are_followed() {
    let mut site = Site::new(&[
        ("shop/__init__.py", ""),
        ("shop/till.py", "class Base:\n    def pay(self):\n        pass\n\nclass Till(Base):\n    def __init__(self):\n        self.many = 1\n\n    def sum(self):\n        return self.many\n"),
        ("main.py", "from shop.till import Till\nimport shop.till as t\n\ntill = Till()\ntill.sum()\ntill.pay()\nt.Base()\n"),
        ("lib/till.rb", "class Till < Base\n  def sum\n    rate\n  end\n\n  def rate\n    1\n  end\nend\n"),
        ("lib/base.rb", "class Base\n  def pay; end\nend\n"),
        ("lib/main.rb", "till = Till.new\ntill.sum\ntill.pay\n"),
        ("src/shop/Till.java", "package shop;\n\npublic class Till implements Payer {\n    private int many;\n    public int sum() { return many; }\n    public void pay() {}\n}\n"),
        ("src/shop/Payer.java", "package shop;\n\npublic interface Payer {\n    void pay();\n}\n"),
        ("src/app/Main.java", "package app;\n\nimport shop.Till;\n\nclass Main {\n    void go() {\n        Till till = new Till();\n        till.sum();\n    }\n}\n"),
    ]);
    for (path, piece, to) in [
        ("main.py", "import Ti|ll", "shop/till.py:5"),
        ("main.py", "till.su|m()", "shop/till.py:9"),
        ("main.py", "till.pa|y()", "shop/till.py:2"),
        ("main.py", "t.Ba|se()", "shop/till.py:1"),
        ("shop/till.py", "return self.ma|ny", "shop/till.py:7"),
        ("lib/main.rb", "Ti|ll.new", "lib/till.rb:1"),
        ("lib/main.rb", "till.su|m", "lib/till.rb:2"),
        ("lib/main.rb", "till.pa|y", "lib/base.rb:2"),
        (
            "src/app/Main.java",
            "import shop.Ti|ll",
            "src/shop/Till.java:3",
        ),
        ("src/app/Main.java", "till.su|m()", "src/shop/Till.java:5"),
        ("src/shop/Till.java", "return ma|ny", "src/shop/Till.java:4"),
    ] {
        assert_eq!(goes(&mut site, path, piece), [to], "{path} {piece}");
    }
    let (line, column) = site.at("src/shop/Payer.java", "interface Pay|er");
    assert_eq!(
        names(
            &site
                .project
                .tree("src/shop/Payer.java", line, column)
                .unwrap()
                .below
        ),
        ["Till"]
    );
}

#[test]
fn a_class_says_what_makes_one() {
    let mut site = shop();
    write(&site.top, "app/Jobs/Pay.php", "<?php\nnamespace App\\Jobs;\nclass Pay extends \\App\\Services\\Cashier {}\nclass Go { function a() { new Pay(); } }\n");
    let (line, column) = site.at("app/Jobs/Pay.php", "new Pa|y()");
    let about = site
        .project
        .about("app/Jobs/Pay.php", line, column)
        .unwrap();
    assert!(
        about.makes.contains("__construct(private Order $order)"),
        "{}",
        about.makes
    );
}

#[test]
fn what_is_in_the_editor_comes_first() {
    let mut site = shop();
    let (line, column) = site.open(
        "app/Jobs/New.php",
        "<?php\nnamespace App\\Jobs;\n\n\nclass Made {}\nclass New_ { function a(Ma|de $b) {} }\n",
    );
    let about = site
        .project
        .about("app/Jobs/New.php", line, column)
        .unwrap();
    assert_eq!((about.spots[0].line, about.sure), (5, true));
    // A file that changes on the disk is read again.
    write(
        &site.top,
        "app/Contracts/Payable.php",
        "<?php\n\nnamespace App\\Contracts;\n\n\n\n\ninterface Payable\n{\n}\n",
    );
    site.project.stale();
    assert_eq!(
        goes(&mut site, "app/Services/Cashier.php", "pay(Pay|able"),
        ["app/Contracts/Payable.php:8"]
    );
}
