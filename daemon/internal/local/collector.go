package local

// CollectorPHP is prepended to every request of the local PHP: dump() and
// dd() of Symfony's VarDumper (Laravel's) are sent to cipid as well as shown,
// with the file and line they come from, grouped by request. It talks to
// cipid over its Unix socket and gives up silently when cipid is away.
const CollectorPHP = `<?php
// Written by cipid (Cipi for Mac) — changes are overwritten.
if (PHP_SAPI !== 'cli' && !defined('CIPI_COLLECTOR')) {
    define('CIPI_COLLECTOR', '%[1]s');
    $GLOBALS['__cipi_request'] = bin2hex(random_bytes(6));
    $__cipi_send = static function (array $event): void {
        $sock = @stream_socket_client('unix://' . CIPI_COLLECTOR, $errno, $errstr, 0.2);
        if (!$sock) { return; }
        $body = json_encode($event + ['request' => $GLOBALS['__cipi_request'], 'site' => $_SERVER['CIPI_SITE'] ?? '', 'url' => ($_SERVER['REQUEST_METHOD'] ?? 'GET') . ' ' . ($_SERVER['REQUEST_URI'] ?? ''), 'time' => microtime(true)], JSON_PARTIAL_OUTPUT_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
        @fwrite($sock, "POST /v1/dumps HTTP/1.1\r\nHost: cipid\r\nContent-Type: application/json\r\nContent-Length: " . strlen($body) . "\r\nConnection: close\r\n\r\n" . $body);
        @fclose($sock);
    };
    $GLOBALS['__cipi_send'] = $__cipi_send;
    // VarDumper is autoloaded later by the app: hook it at the first dump.
    spl_autoload_register(static function (string $class) {
        if ($class !== 'Symfony\Component\VarDumper\VarDumper' || defined('CIPI_VARDUMPER_HOOKED')) { return; }
        define('CIPI_VARDUMPER_HOOKED', true);
        spl_autoload_call($class);
        if (!class_exists($class, false)) { return; }
        $previous = null;
        $previous = \Symfony\Component\VarDumper\VarDumper::setHandler(static function ($var, ?string $label = null) use (&$previous) {
            $data = (new \Symfony\Component\VarDumper\Cloner\VarCloner())->cloneVar($var);
            $html = new \Symfony\Component\VarDumper\Dumper\HtmlDumper();
            try {
                $text = new \Symfony\Component\VarDumper\Dumper\CliDumper();
                $frame = ['file' => '', 'line' => 0];
                foreach (debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS, 12) as $f) {
                    if (isset($f['file']) && !str_contains($f['file'], '/vendor/symfony/var-dumper/') && !str_contains($f['file'], '/vendor/laravel/framework/src/Illuminate/Foundation/helpers.php')) { $frame = $f; break; }
                }
                ($GLOBALS['__cipi_send'])(['type' => 'dump', 'label' => $label, 'html' => $html->dump($data, true), 'text' => $text->dump($data, true), 'file' => $frame['file'] ?? '', 'line' => $frame['line'] ?? 0]);
            } catch (\Throwable $e) {
            }
            // Shown in the page as without Cipi.
            if ($previous) { $previous($var, $label); } else { $html->dump($label === null ? $data : $data->withContext(['label' => $label])); }
        });
    }, true, true);
}
`
