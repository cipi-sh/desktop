//! Changes that are done everywhere at once.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    missing_docs
)]
mod site;

use std::collections::{HashMap, HashSet};

use cipi_code::change::{Plan, Selection};
use site::{shop, write, Site};

/// Asks for a change where the `|` is; two of them are a selection.
fn plan(site: &mut Site, path: &str, piece: &str, id: &str, value: &str) -> Result<Plan, String> {
    plan_with(site, path, piece, id, value, "")
}
fn plan_with(
    site: &mut Site,
    path: &str,
    piece: &str,
    id: &str,
    value: &str,
    with: &str,
) -> Result<Plan, String> {
    let selection = select(site, path, piece);
    site.project.plan(path, selection, id, value, with)
}
fn select(site: &Site, path: &str, piece: &str) -> Selection {
    let second = piece.rfind('|').unwrap();
    let first = piece.find('|').unwrap();
    if first == second {
        let from = site.at(path, piece);
        return Selection { from, to: from };
    }
    let from = site.at(
        path,
        &format!("{}{}", &piece[..second], &piece[second + 1..]),
    );
    let to = site.at(path, &format!("{}{}", &piece[..first], &piece[first + 1..]));
    Selection { from, to }
}
/// What the files are after, all changes taken.
fn done(site: &Site, plan: &Plan) -> HashMap<String, String> {
    plan.paths()
        .into_iter()
        .map(|p| {
            let text = site.project.text(&p).unwrap();
            let after = plan.after(&p, &text, &HashSet::new()).unwrap();
            (p, after)
        })
        .collect()
}
fn titles(site: &mut Site, path: &str, piece: &str) -> Vec<String> {
    let selection = select(site, path, piece);
    site.project
        .actions(path, selection)
        .into_iter()
        .map(|a| a.title)
        .collect()
}

#[test]
fn a_method_is_renamed_with_who_promised_it() {
    let mut site = shop();
    let plan = plan(
        &mut site,
        "app/Services/Cashier.php",
        "$what->to|tal()",
        "rename",
        "amount",
    )
    .unwrap();
    let after = done(&site, &plan);
    assert!(after["app/Contracts/Payable.php"].contains("function amount(): int;"));
    assert!(after["app/Models/Order.php"].contains("function amount(): int"));
    assert!(after["app/Models/Invoice.php"].contains("function amount(): int"));
    assert!(after["app/Services/Cashier.php"].contains("$what->amount() + $this->order->amount()"));
    assert!(after["resources/views/orders/show.blade.php"].contains("$order->amount()"));
    assert!(plan.moves.is_empty());
}

#[test]
fn a_class_is_renamed_with_its_file() {
    let mut site = shop();
    write(&site.top, "config/shop.php", "<?php\nreturn ['model' => 'App\\\\Models\\\\Order', 'other' => 'App\\\\Models\\\\OrderLine'];\n");
    let plan = plan(
        &mut site,
        "app/Services/Cashier.php",
        "private Or|der $order",
        "rename",
        "Purchase",
    )
    .unwrap();
    let after = done(&site, &plan);
    assert_eq!(plan.moves.len(), 1);
    assert_eq!(
        (plan.moves[0].from.as_str(), plan.moves[0].to.as_str()),
        ("app/Models/Order.php", "app/Models/Purchase.php")
    );
    assert!(after["app/Models/Order.php"].contains("class Purchase extends Model"));
    let cashier = &after["app/Services/Cashier.php"];
    assert!(
        cashier.contains("use App\\Models\\Purchase;")
            && cashier.contains("private Purchase $order"),
        "{cashier}"
    );
    assert!(after["app/Http/OrderController.php"].contains("show(Purchase $order)"));
    assert!(after["app/Http/OrderController.php"].contains("class OrderController"));
    // A text with its name is offered, and not taken for sure.
    let config = &after["config/shop.php"];
    assert!(
        config.contains("'App\\\\Models\\\\Purchase'") && config.contains("OrderLine'"),
        "{config}"
    );
    let preview = plan.preview();
    let file = preview
        .files
        .iter()
        .find(|f| f.path == "config/shop.php")
        .unwrap();
    assert!(file.changes.iter().all(|c| !c.sure));
    // Without it, the file is as it was.
    let skip: HashSet<usize> = file.changes.iter().map(|c| c.id).collect();
    let text = site.project.text("config/shop.php").unwrap();
    assert_eq!(plan.after("config/shop.php", &text, &skip).unwrap(), text);
    assert!(plan.after("config/shop.php", "other", &skip).is_err());
}

#[test]
fn a_scope_is_renamed_where_it_is_asked() {
    let mut site = shop();
    write(&site.top, "app/Jobs/Job.php", "<?php\nnamespace App\\Jobs;\nuse App\\Models\\Order;\nclass Job { function handle() { return Order::paid()->first(); } }\n");
    let plan_ = plan(
        &mut site,
        "app/Models/Order.php",
        "function scope|Paid",
        "rename",
        "scopeSettled",
    )
    .unwrap();
    let after = done(&site, &plan_);
    assert!(after["app/Models/Order.php"].contains("scopeSettled($query)"));
    assert!(after["app/Jobs/Job.php"].contains("Order::settled()->first()"));
    let no = plan(
        &mut site,
        "app/Models/Order.php",
        "function scope|Paid",
        "rename",
        "settled",
    )
    .unwrap_err();
    assert!(no.contains("scope"), "{no}");
}

#[test]
fn a_parameter_that_is_a_property_is_one_thing() {
    let mut site = shop();
    let plan_ = plan(
        &mut site,
        "app/Services/Cashier.php",
        "private Order $or|der",
        "rename",
        "$basket",
    )
    .unwrap();
    let after = done(&site, &plan_);
    let text = &after["app/Services/Cashier.php"];
    assert!(
        text.contains("private Order $basket)") && text.contains("$this->basket->total()"),
        "{text}"
    );
    assert_eq!(after.len(), 1);
}

#[test]
fn a_variable_is_renamed_in_its_function() {
    let mut site = shop();
    let plan_ = plan(
        &mut site,
        "app/Services/Cashier.php",
        "$su|m = ",
        "rename",
        "total",
    )
    .unwrap();
    let text = &done(&site, &plan_)["app/Services/Cashier.php"];
    assert!(
        text.contains("$total = $what->total()") && text.contains("return $total;"),
        "{text}"
    );
    assert!(plan(
        &mut site,
        "app/Services/Cashier.php",
        "$su|m = ",
        "rename",
        "what"
    )
    .is_err());
    assert!(plan(
        &mut site,
        "app/Services/Cashier.php",
        "$su|m = ",
        "rename",
        "9lives"
    )
    .is_err());
    assert!(plan(
        &mut site,
        "app/Services/Cashier.php",
        "$su|m = ",
        "rename",
        "this"
    )
    .is_err());
}

#[test]
fn what_is_of_others_keeps_its_name() {
    let mut site = shop();
    write(&site.top, "app/Models/Tag.php", "<?php\nnamespace App\\Models;\nuse Illuminate\\Database\\Eloquent\\Model;\nclass Tag extends Model { public function save(array $options = []): bool { return true; } }\n");
    let no = plan(
        &mut site,
        "app/Models/Tag.php",
        "function sa|ve",
        "rename",
        "keep",
    )
    .unwrap_err();
    assert!(no.contains("Illuminate\\Database\\Eloquent\\Model"), "{no}");
    assert!(plan(
        &mut site,
        "app/Models/Order.php",
        "extends Mo|del",
        "rename",
        "Thing"
    )
    .is_err());
    assert!(plan(
        &mut site,
        "app/Services/Cashier.php",
        "function __con|struct",
        "rename",
        "make"
    )
    .is_err());
    let no = plan(
        &mut site,
        "app/Models/Order.php",
        "function hid|den",
        "rename",
        "total",
    )
    .unwrap_err();
    assert!(no.contains("already"), "{no}");
    let no = plan(
        &mut site,
        "app/Models/Order.php",
        "class Or|der",
        "rename",
        "Invoice",
    )
    .unwrap_err();
    assert!(no.contains("already"), "{no}");
}

#[test]
fn a_view_is_renamed_where_it_is_shown() {
    let mut site = shop();
    let plan_ = plan(
        &mut site,
        "app/Http/OrderController.php",
        "'orders.sh|ow'",
        "rename",
        "orders.one",
    )
    .unwrap();
    let after = done(&site, &plan_);
    assert!(after["app/Http/OrderController.php"].contains("view('orders.one'"));
    assert_eq!(plan_.moves[0].to, "resources/views/orders/one.blade.php");
    assert!(
        !after.contains_key("routes/web.php"),
        "a route of the same name is another thing"
    );
    assert!(plan(
        &mut site,
        "app/Http/OrderController.php",
        "'orders.sh|ow'",
        "rename",
        "../../x"
    )
    .is_err());
}

#[test]
fn a_class_goes_to_another_namespace() {
    let mut site = shop();
    write(&site.top, "app/Models/Line.php", "<?php\n\nnamespace App\\Models;\n\nclass Line\n{\n    public function of(Order $order): Invoice {}\n}\n");
    write(&site.top, "app/Group.php", "<?php\n\nnamespace App;\n\nuse App\\Models\\{Invoice, Order};\n\nclass Group { public Order $a; public Invoice $b; }\n");
    let plan_ = plan(
        &mut site,
        "app/Models/Order.php",
        "class Or|der",
        "move",
        "App\\Domain\\Sales",
    )
    .unwrap();
    let after = done(&site, &plan_);
    assert_eq!(plan_.moves[0].to, "app/Domain/Sales/Order.php");
    assert!(after["app/Models/Order.php"].contains("namespace App\\Domain\\Sales;"));
    assert!(after["app/Services/Cashier.php"].contains("use App\\Domain\\Sales\\Order;"));
    // Who was beside it has to bring it in now.
    let line = &after["app/Models/Line.php"];
    assert!(
        line.contains("use App\\Domain\\Sales\\Order;") && line.contains("of(Order $order)"),
        "{line}"
    );
    let group = &after["app/Group.php"];
    assert!(
        group.contains("use App\\Models\\{Invoice};")
            && group.contains("use App\\Domain\\Sales\\Order;"),
        "{group}"
    );
    // And what it has beside is brought in by it.
    let plan_ = plan(
        &mut site,
        "app/Models/Line.php",
        "class Li|ne",
        "move",
        "App\\Lines",
    )
    .unwrap();
    let line = &done(&site, &plan_)["app/Models/Line.php"];
    assert!(
        line.contains("use App\\Models\\Order;") && line.contains("use App\\Models\\Invoice;"),
        "{line}"
    );
    assert!(plan(
        &mut site,
        "app/Models/Line.php",
        "class Li|ne",
        "move",
        "App\\9"
    )
    .is_err());
}

const TILL: &str = "<?php

namespace App;

class Till
{
    public function close(array $lines, int $tax): int
    {
        $sum = 0;
        foreach ($lines as $line) {
            $sum += $line['price'] * $line['many'];
        }
        $sum = $sum + $tax;
        $name = strtoupper('till');
        logger($name.' closed');

        return round($sum / 100);
    }

    public static function open(): array
    {
        $now = time();

        return ['at' => $now + 1, 'again' => $now];
    }
}
";

#[test]
fn a_value_gets_a_name() {
    let mut site = shop();
    write(&site.top, "app/Till.php", TILL);
    let titles_ = titles(
        &mut site,
        "app/Till.php",
        "|$line['price'] * $line['many']|",
    );
    assert_eq!(titles_, ["Extract variable", "Extract method"]);
    let plan_ = plan(
        &mut site,
        "app/Till.php",
        "|$line['price'] * $line['many']|",
        "extract_variable",
        "price",
    )
    .unwrap();
    let text = &done(&site, &plan_)["app/Till.php"];
    assert!(
        text.contains(
            "            $price = $line['price'] * $line['many'];\n            $sum += $price;\n"
        ),
        "{text}"
    );
    assert!(plan(
        &mut site,
        "app/Till.php",
        "|$line['price'] * $li|ne['many']",
        "extract_variable",
        "price"
    )
    .is_err());
    // What is all of a line only gets a name.
    write(
        &site.top,
        "app/Alone.php",
        "<?php\nfunction a() {\n    make();\n}\n",
    );
    let plan_ = plan(
        &mut site,
        "app/Alone.php",
        "|make()|",
        "extract_variable",
        "made",
    )
    .unwrap();
    assert!(done(&site, &plan_)["app/Alone.php"].contains("    $made = make();\n"));
}

#[test]
fn some_lines_become_a_method() {
    let mut site = shop();
    write(&site.top, "app/Till.php", TILL);
    let piece = "|$sum = 0;\n        foreach ($lines as $line) {\n            $sum += $line['price'] * $line['many'];\n        }|";
    let plan_ = plan(&mut site, "app/Till.php", piece, "extract_method", "sum").unwrap();
    let text = &done(&site, &plan_)["app/Till.php"];
    assert!(
        text.contains("        $sum = $this->sum($lines);\n        $sum = $sum + $tax;"),
        "{text}"
    );
    assert!(text.contains("    private function sum(array $lines)\n    {\n        $sum = 0;\n        foreach ($lines as $line) {\n            $sum += $line['price'] * $line['many'];\n        }\n\n        return $sum;\n    }"), "{text}");
    // It asks for what it changes.
    let plan_ = plan(
        &mut site,
        "app/Till.php",
        "|$sum = $sum + $tax;|",
        "extract_method",
        "taxed",
    )
    .unwrap();
    let text = &done(&site, &plan_)["app/Till.php"];
    assert!(
        text.contains("$sum = $this->taxed($sum, $tax);")
            && text.contains("private function taxed($sum, int $tax)"),
        "{text}"
    );
    // Nothing is left for after.
    let plan_ = plan(
        &mut site,
        "app/Till.php",
        "|$name = strtoupper('till');\n        logger($name.' closed');|",
        "extract_method",
        "say",
    )
    .unwrap();
    let text = &done(&site, &plan_)["app/Till.php"];
    assert!(
        text.contains("        $this->say();\n") && text.contains("private function say(): void"),
        "{text}"
    );
    // The end of a method keeps its return.
    let plan_ = plan(
        &mut site,
        "app/Till.php",
        "|return round($sum / 100);|",
        "extract_method",
        "rounded",
    )
    .unwrap();
    let text = &done(&site, &plan_)["app/Till.php"];
    assert!(
        text.contains("return $this->rounded($sum);")
            && text.contains("private function rounded($sum): int"),
        "{text}"
    );
    // A value, in a method of the class.
    let plan_ = plan(
        &mut site,
        "app/Till.php",
        "|$now + 1|",
        "extract_method",
        "soon",
    )
    .unwrap();
    let text = &done(&site, &plan_)["app/Till.php"];
    assert!(
        text.contains("'at' => self::soon($now)")
            && text.contains("private static function soon($now)\n    {\n        return $now + 1;"),
        "{text}"
    );
    assert!(plan(
        &mut site,
        "app/Till.php",
        "|$now + 1|",
        "extract_method",
        "open"
    )
    .is_err());
}

#[test]
fn a_value_goes_back_in_place() {
    let mut site = shop();
    write(&site.top, "app/Till.php", TILL);
    let plan_ = plan(&mut site, "app/Till.php", "$na|me = ", "inline", "").unwrap();
    let text = &done(&site, &plan_)["app/Till.php"];
    assert!(
        text.contains(
            "        $sum = $sum + $tax;\n        logger(strtoupper('till').' closed');\n"
        ),
        "{text}"
    );
    assert!(plan(&mut site, "app/Till.php", "$su|m = 0", "inline", "")
        .unwrap_err()
        .contains("more than once"));
    let plan_ = plan(&mut site, "app/Till.php", "'again' => $no|w", "inline", "").unwrap();
    assert!(plan_.notes[0].contains("2 times"));
    write(
        &site.top,
        "app/Loose.php",
        "<?php\nfunction a($b) {\n    $c = $b + 1;\n    return $c * 2;\n}\n",
    );
    let plan_ = plan(&mut site, "app/Loose.php", "$|c = ", "inline", "").unwrap();
    assert_eq!(
        done(&site, &plan_)["app/Loose.php"],
        "<?php\nfunction a($b) {\n    return ($b + 1) * 2;\n}\n"
    );
}

#[test]
fn what_is_missing_is_written() {
    let mut site = shop();
    write(&site.top, "app/Contracts/Shipper.php", "<?php\n\nnamespace App\\Contracts;\n\nuse App\\Models\\Order;\n\ninterface Shipper\n{\n    public function ship(Order $order, ?string $how = null): Payable;\n    public static function named(): string;\n}\n");
    write(&site.top, "app/Ship.php", "<?php\n\nnamespace App;\n\nuse App\\Contracts\\Shipper;\n\nclass Ship implements Shipper\n{\n}\n");
    assert!(titles(&mut site, "app/Ship.php", "class Sh|ip")
        .contains(&"Write the 2 methods Ship is missing".to_owned()));
    let plan_ = plan(&mut site, "app/Ship.php", "class Sh|ip", "implement", "").unwrap();
    let text = &done(&site, &plan_)["app/Ship.php"];
    assert_eq!(
        text,
        "<?php

namespace App;

use App\\Contracts\\Payable;
use App\\Contracts\\Shipper;
use App\\Models\\Order;

class Ship implements Shipper
{
    public function ship(Order $order, ?string $how = null): Payable
    {
        //
    }

    public static function named(): string
    {
        //
    }
}
"
    );
    // Who has it all is not missing anything.
    assert!(plan(
        &mut site,
        "app/Models/Order.php",
        "class Or|der",
        "implement",
        ""
    )
    .is_err());
}

#[test]
fn a_class_is_brought_in() {
    let mut site = shop();
    write(
        &site.top,
        "app/Ship.php",
        "<?php\n\nnamespace App;\n\nclass Ship\n{\n    public Order $order;\n}\n",
    );
    let selection = select(&site, "app/Ship.php", "public Or|der");
    let actions = site.project.actions("app/Ship.php", selection);
    let import = actions.iter().find(|a| a.id == "import").unwrap();
    assert_eq!(import.with, "App\\Models\\Order");
    let plan_ = plan_with(
        &mut site,
        "app/Ship.php",
        "public Or|der",
        "import",
        "",
        "App\\Models\\Order",
    )
    .unwrap();
    assert!(done(&site, &plan_)["app/Ship.php"]
        .contains("namespace App;\n\nuse App\\Models\\Order;\n\nclass Ship"));
    write(&site.top, "app/Untidy.php", "<?php\n\nnamespace App;\n\nuse App\\Models\\Order;\nuse App\\Contracts\\Payable;\nuse App\\Models\\Invoice;\n\nclass Untidy { public Order $a; public Payable $b; }\n");
    let plan_ = plan(&mut site, "app/Untidy.php", "class Un|tidy", "tidy", "").unwrap();
    let text = &done(&site, &plan_)["app/Untidy.php"];
    assert!(
        text.contains("use App\\Contracts\\Payable;\nuse App\\Models\\Order;\n\nclass"),
        "{text}"
    );
    assert!(plan_.notes[0].contains("Invoice"));
}

#[test]
fn other_languages_are_renamed_too() {
    let mut site = Site::new(&[
        ("package.json", "{}"),
        ("src/cart.ts", "export class Cart {\n  total(): number { return 1; }\n}\nexport function open() { const cart = new Cart(); return { cart }; }\n"),
        ("src/app.ts", "import { Cart } from './cart';\nconst c: Cart = new Cart();\nc.total();\n"),
        ("src/lib.rs", "pub mod till;\nuse till::Till;\npub fn go(t: &Till) -> u32 { t.sum() }\n"),
        ("src/till.rs", "pub struct Till { pub many: u32 }\nimpl Till {\n    pub fn sum(&self) -> u32 { self.many * 2 }\n}\n"),
        ("go.mod", "module shop\n"),
        ("main.go", "package main\n\nfunc main() {\n\tt := NewTill()\n\tt.Sum()\n}\n"),
        ("till.go", "package main\n\ntype Till struct{}\n\nfunc NewTill() *Till { return &Till{} }\n\nfunc (t *Till) Sum() int { return 1 }\n"),
        ("shop/till.py", "class Till:\n    def sum(self):\n        rate = 2\n        return rate\n\ndef go():\n    return Till().sum()\n"),
    ]);
    let after = {
        let p = plan(&mut site, "src/cart.ts", "class Ca|rt", "rename", "Basket").unwrap();
        done(&site, &p)
    };
    assert!(
        after["src/app.ts"]
            .contains("import { Basket } from './cart';\nconst c: Basket = new Basket();"),
        "{}",
        after["src/app.ts"]
    );
    assert!(after["src/cart.ts"].contains("new Basket()"));
    let after = {
        let p = plan(&mut site, "src/cart.ts", "const ca|rt", "rename", "basket").unwrap();
        done(&site, &p)
    };
    assert!(
        after["src/cart.ts"].contains("const basket = new Cart(); return { cart: basket };"),
        "{}",
        after["src/cart.ts"]
    );
    let after = {
        let p = plan(&mut site, "src/till.rs", "fn su|m", "rename", "total").unwrap();
        done(&site, &p)
    };
    assert!(after["src/lib.rs"].contains("t.total()"));
    let after = {
        let p = plan(&mut site, "till.go", ") Su|m()", "rename", "Total").unwrap();
        done(&site, &p)
    };
    assert!(
        after["main.go"].contains("t.Total()"),
        "{}",
        after["main.go"]
    );
    let after = {
        let p = plan(&mut site, "shop/till.py", "def su|m", "rename", "total").unwrap();
        done(&site, &p)
    };
    assert!(
        after["shop/till.py"].contains("def total(self)")
            && after["shop/till.py"].contains("Till().total()")
    );
    // And their variables.
    let p = plan(&mut site, "shop/till.py", "return ra|te", "inline", "").unwrap();
    assert!(done(&site, &p)["shop/till.py"].contains("    def sum(self):\n        return 2\n"));
    let p = plan(
        &mut site,
        "src/till.rs",
        "{ |self.many * 2| }",
        "extract_variable",
        "twice",
    )
    .unwrap();
    assert!(
        done(&site, &p)["src/till.rs"].contains("let twice = self.many * 2;\n"),
        "{}",
        done(&site, &p)["src/till.rs"]
    );
}
