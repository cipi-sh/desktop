//! What is offered while writing.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    missing_docs
)]
mod site;

use cipi_code::complete::{Item, Offer};
use site::{shop, Site};

fn ask(site: &mut Site, path: &str, text: &str) -> Offer {
    let (line, column) = site.open(path, text);
    site.project
        .complete(path, line, column, false)
        .unwrap_or_default()
}
fn names(offer: &Offer) -> Vec<&str> {
    offer.items.iter().map(|i| i.name.as_str()).collect()
}
fn item<'a>(offer: &'a Offer, name: &str) -> &'a Item {
    offer
        .items
        .iter()
        .find(|i| i.name == name)
        .unwrap_or_else(|| panic!("no {name} in {:?}", names(offer)))
}
/// A file of PHP with one line of a method.
fn php(line: &str) -> String {
    format!("<?php\n\nnamespace App\\Jobs;\n\nuse App\\Models\\Order;\n\nclass Job\n{{\n    public function handle(Order $order, int $many)\n    {{\n        $first = 1;\n        {line}\n\n        return $first;\n    }}\n}}\n")
}
const JOB: &str = "app/Jobs/Job.php";

#[test]
fn a_value_has_what_its_class_has() {
    let mut site = shop();
    let offer = ask(&mut site, JOB, &php("$order->|"));
    assert!(offer.whole);
    let all = names(&offer);
    for name in [
        "total",
        "save",
        "number",
        "created_at",
        "full_name",
        "where",
        "paid",
    ] {
        assert!(all.contains(&name), "no {name} in {all:?}");
    }
    // What is hidden, and what is asked to the class.
    for name in ["hidden", "secret", "inner", "open", "PAID", "__construct"] {
        assert!(!all.contains(&name), "{name} in {all:?}");
    }
    let total = item(&offer, "total");
    assert!(total.call && !total.takes);
    assert!(item(&offer, "where").takes);
    assert_eq!(item(&offer, "number").says, "a column, string");
    // Inside of a call that is not closed, and in the middle of a chain.
    assert!(names(&ask(&mut site, JOB, &php("foo([1, $order->to|"))).contains(&"total"));
    assert!(names(&ask(
        &mut site,
        JOB,
        &php("$order->where('a', 1)->first()->to|")
    ))
    .contains(&"total"));
}

#[test]
fn a_class_has_what_is_asked_to_it() {
    let mut site = shop();
    let all = ask(&mut site, JOB, &php("$a = Order::|"));
    let all = names(&all);
    for name in ["PAID", "open", "all", "where", "class", "paid"] {
        assert!(all.contains(&name), "no {name} in {all:?}");
    }
    assert!(!all.contains(&"total") && !all.contains(&"save"), "{all:?}");
    // From the inside everything is there.
    let text = "<?php\nnamespace App\\Models;\nclass Order extends \\Illuminate\\Database\\Eloquent\\Model {\n private $secret;\n private function hidden() {}\n function a() { $this->|\n }\n}\n";
    let all = ask(&mut site, "app/Models/Order.php", text);
    let all = names(&all);
    assert!(
        all.contains(&"hidden") && all.contains(&"secret") && all.contains(&"inner"),
        "{all:?}"
    );
}

#[test]
fn a_class_comes_with_its_use() {
    let mut site = shop();
    let offer = ask(&mut site, JOB, &php("$a = new Inv|"));
    assert_eq!(offer.items[0].name, "Invoice");
    assert_eq!(offer.items[0].says, "App\\Models");
    let also = offer.items[0].also.clone().unwrap();
    assert_eq!(
        (also.line, also.column, also.text.as_str()),
        (5, 1, "use App\\Models\\Invoice;\n")
    );
    // It is there already.
    assert_eq!(
        item(&ask(&mut site, JOB, &php("$a = new Ord|")), "Order").also,
        None
    );
    // Of a package, that nobody has read.
    let period = ask(&mut site, JOB, &php("$a = new CarbonP|"));
    assert_eq!(
        item(&period, "CarbonPeriod").also.as_ref().unwrap().text,
        "\nuse Carbon\\CarbonPeriod;"
    );
    // `use` takes all of the name.
    let (line, column) = site.open(JOB, "<?php\nnamespace App\\Jobs;\nuse App\\Models\\Inv|\n");
    let offer = site.project.complete(JOB, line, column, false).unwrap();
    assert_eq!(
        (offer.from, offer.items[0].put.as_str()),
        (5, "App\\Models\\Invoice")
    );
    // What is implemented is an interface.
    let all = ask(&mut site, JOB, "<?php\nclass A implements Pay|");
    assert_eq!(names(&all), ["Payable"]);
    // A new file: its class has its name.
    assert_eq!(
        names(&ask(
            &mut site,
            "app/Jobs/Ship.php",
            "<?php\nnamespace App\\Jobs;\nclass |"
        )),
        ["Ship"]
    );
    assert_eq!(
        names(&ask(&mut site, "app/Jobs/Ship.php", "<?php\nnamespace |")),
        ["App\\Jobs"]
    );
}

#[test]
fn variables_and_words() {
    let mut site = shop();
    let offer = ask(&mut site, JOB, &php("echo $|"));
    let all = names(&offer);
    assert!(
        ["order", "many", "first", "this"]
            .iter()
            .all(|n| all.contains(n)),
        "{all:?}"
    );
    assert!(names(&ask(&mut site, JOB, &php("ret|"))).contains(&"return"));
    let sum = ask(&mut site, JOB, &php("array_su|"));
    assert!(sum.items[0].call && sum.items[0].takes && sum.items[0].name == "array_sum");
    // Neither in comments nor in the middle of nothing.
    assert!(ask(&mut site, JOB, &php("// Inv|")).items.is_empty());
    assert!(ask(&mut site, JOB, &php("$a = |")).items.is_empty());
    assert!(ask(&mut site, JOB, &php("$a = 12|")).items.is_empty());
}

#[test]
fn a_text_is_one_of_those_there_are() {
    let mut site = shop();
    assert_eq!(
        names(&ask(&mut site, JOB, &php("return view('ord|');"))),
        ["orders.show", "components.card"]
    );
    assert_eq!(
        names(&ask(&mut site, JOB, &php("return route('|"))),
        ["orders.show"]
    );
    let env = ask(
        &mut site,
        "config/app.php",
        "<?php return ['a' => env('S|')];",
    );
    assert_eq!(names(&env), ["APP_NAME", "STRIPE_SECRET"]);
    assert!(!format!("{env:?}").contains("sk_never_shown"));
    assert!(ask(&mut site, JOB, &php("$a = 'Inv|';")).items.is_empty());
}

#[test]
fn a_view_knows_what_it_is_given() {
    let mut site = shop();
    let view = "resources/views/orders/show.blade.php";
    assert!(names(&ask(&mut site, view, "<p>{{ $|")).contains(&"order"));
    assert!(names(&ask(&mut site, view, "<p>{{ $order->| }}</p>")).contains(&"total"));
    assert_eq!(names(&ask(&mut site, view, "<div><x-ca|</div>")), ["card"]);
}

#[test]
fn javascript_brings_in_what_it_uses() {
    let mut site = Site::new(&[
        ("tsconfig.json", r#"{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}"#),
        ("src/lib/money.ts", "export function inCents(value: number): number { return value * 100; }\nexport const currency = 'EUR';\nfunction hidden() {}\nexport default class Money { amount = 1; add(other: Money): Money { return this; } }\n"),
        ("src/ui/PriceTag.vue", "<script setup lang=\"ts\">\n</script>\n"),
        ("src/pages/cart.ts", ""),
    ]);
    let cart = "src/pages/cart.ts";
    let offer = ask(
        &mut site,
        cart,
        "import { currency } from \"@/lib/money\";\n\nconst a = inC|",
    );
    let also = item(&offer, "inCents").also.clone().unwrap();
    assert_eq!(
        (also.line, also.column, also.text.as_str()),
        (1, 18, ", inCents")
    );
    let offer = ask(&mut site, cart, "const a = new Mon|");
    assert_eq!(
        item(&offer, "Money").also.as_ref().unwrap().text,
        "import Money from \"@/lib/money\";\n\n"
    );
    assert!(!names(&ask(&mut site, cart, "hidd|")).contains(&"hidden"));
    let vue = ask(
        &mut site,
        "src/pages/Cart.vue",
        "<script setup lang=\"ts\">\nconst a = Pric|\n</script>\n",
    );
    assert_eq!(
        item(&vue, "PriceTag").also.as_ref().unwrap().text,
        "import PriceTag from \"@/ui/PriceTag.vue\";\n\n"
    );
    let offer = ask(
        &mut site,
        cart,
        "import Money from \"@/lib/money\";\nconst a = new Money();\na.|\n",
    );
    assert_eq!(names(&offer), ["add", "amount"]);
}

#[test]
fn rust_and_go_know_their_own() {
    let mut site = Site::new(&[
        ("src/order.rs", "pub struct Order { pub total: i64 }\nimpl Order { pub fn new(total: i64) -> Self { Self { total } } pub fn paid(&self) -> bool { true } }\n"),
        ("src/main.rs", ""),
        ("shop/order.go", "package shop\n\ntype Order struct { Total int }\n\nfunc (o *Order) Paid() bool { return true }\n"),
        ("shop/main.go", ""),
    ]);
    let offer = ask(
        &mut site,
        "src/main.rs",
        "mod order;\nuse order::Order;\nfn a(order: &Order) {\n    order.|\n}\n",
    );
    assert!(
        ["paid", "total"].iter().all(|n| names(&offer).contains(n)),
        "{:?}",
        names(&offer)
    );
    let offer = ask(
        &mut site,
        "shop/main.go",
        "package shop\n\nfunc a(o *Order) {\n\to.|\n}\n",
    );
    assert!(
        ["Paid", "Total"].iter().all(|n| names(&offer).contains(n)),
        "{:?}",
        names(&offer)
    );
}
