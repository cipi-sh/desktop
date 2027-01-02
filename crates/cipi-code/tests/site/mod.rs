//! A small site to ask things to: the place asked about is a `|` in a text.
#![allow(
    dead_code,
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    missing_docs
)]

use std::collections::HashMap;

use cipi_code::project::Project;
use cipi_code::text::Lines;
use tempfile::TempDir;

pub struct Site {
    pub top: TempDir,
    pub project: Project,
}

impl Site {
    pub fn new(files: &[(&str, &str)]) -> Self {
        let top = tempfile::tempdir().unwrap();
        for (path, text) in files {
            write(&top, path, text);
        }
        let project = Project::new(top.path());
        Self { top, project }
    }

    /// Puts a text in the editor, and says where its `|` is.
    pub fn open(&mut self, path: &str, text: &str) -> (usize, usize) {
        let at = text.find('|').expect("a cursor");
        let clean = format!("{}{}", &text[..at], &text[at + 1..]);
        let place = Lines::new(&clean).place(&clean, at);
        self.project.open(HashMap::from([(path.to_owned(), clean)]));
        place
    }

    /// Where a piece of a file is, with a `|` in it.
    pub fn at(&self, path: &str, piece: &str) -> (usize, usize) {
        let text = self.project.text(path).unwrap();
        let n = piece.find('|').unwrap_or(0);
        let clean = piece.replacen('|', "", 1);
        let at = text
            .find(&clean)
            .unwrap_or_else(|| panic!("{path} has no {clean}"));
        Lines::new(&text).place(&text, at + n)
    }
}

pub fn write(top: &TempDir, path: &str, text: &str) {
    let path = top.path().join(path);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

pub const MODEL: &str = "<?php
namespace Illuminate\\Database\\Eloquent;
abstract class Model {
    public function save(array $options = []): bool {}
    public static function all(): array {}
    protected function inner() {}
    public function hasMany(string $related): Relations\\HasMany {}
}
";
pub const BUILDER: &str = "<?php
namespace Illuminate\\Database\\Eloquent;
/** @template TModel */
class Builder {
    /** @return static */
    public function where($column, $value = null) {}
    /** @return TModel|null */
    public function first() {}
}
";

/// A shop in Laravel, as small as it can be.
pub fn shop() -> Site {
    Site::new(&[
        ("composer.json", r#"{"autoload":{"psr-4":{"App\\":"app/"}}}"#),
        ("vendor/composer/autoload_psr4.php", "<?php\n$vendorDir = dirname(__DIR__);\n$baseDir = dirname($vendorDir);\nreturn array(\n    'Illuminate\\\\Database\\\\' => array($vendorDir . '/laravel/Database'),\n    'Carbon\\\\' => array($vendorDir . '/carbon/src'),\n    'App\\\\' => array($baseDir . '/app'),\n);\n"),
        ("vendor/laravel/Database/Eloquent/Model.php", MODEL),
        ("vendor/laravel/Database/Eloquent/Builder.php", BUILDER),
        ("vendor/carbon/src/CarbonPeriod.php", "<?php namespace Carbon; class CarbonPeriod {}"),
        ("app/Models/Order.php", "<?php

namespace App\\Models;

use App\\Contracts\\Payable;
use Illuminate\\Database\\Eloquent\\Model;

class Order extends Model implements Payable
{
    public const PAID = 'paid';
    private string $secret = '';

    public function total(): int
    {
        return $this->hidden() + 1;
    }

    public function scopePaid($query) {}

    public static function open(int $id): self {}

    private function hidden(): int { return 1; }

    public function getFullNameAttribute(): string { return ''; }
}
"),
        ("app/Contracts/Payable.php", "<?php

namespace App\\Contracts;

interface Payable
{
    /** What has to be paid, in cents. */
    public function total(): int;
}
"),
        ("app/Models/Invoice.php", "<?php

namespace App\\Models;

use App\\Contracts\\Payable;

final class Invoice implements Payable
{
    public function total(): int { return 0; }
}
"),
        ("app/Services/Cashier.php", "<?php

namespace App\\Services;

use App\\Contracts\\Payable;
use App\\Models\\Order;

class Cashier
{
    public function __construct(private Order $order) {}

    public function pay(Payable $what): int
    {
        $sum = $what->total() + $this->order->total();

        return $sum;
    }
}
"),
        ("database/migrations/2024_create_orders_table.php", "<?php return new class { function up() { Schema::create('orders', function (Blueprint $table) { $table->id(); $table->string('number'); $table->timestamps(); }); } };"),
        ("resources/views/orders/show.blade.php", "<h1>{{ $order->total() }}</h1>\n"),
        ("resources/views/components/card.blade.php", "<div></div>\n"),
        ("app/Http/OrderController.php", "<?php

namespace App\\Http;

use App\\Models\\Order;

class OrderController
{
    public function show(Order $order)
    {
        return view('orders.show', ['order' => $order]);
    }
}
"),
        ("routes/web.php", "<?php\nRoute::get('/orders/{order}', [App\\Http\\OrderController::class, 'show'])->name('orders.show');\n"),
        (".env", "APP_NAME=Shop\nSTRIPE_SECRET=sk_never_shown\n"),
    ])
}
