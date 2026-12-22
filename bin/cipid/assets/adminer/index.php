<?php
$cipiLogin = isset($_SERVER['CIPI_WEB_TOOL_LOGIN']) ? $_SERVER['CIPI_WEB_TOOL_LOGIN'] : null;
unset($_SERVER['CIPI_WEB_TOOL_LOGIN']);

/**
 * Cipi's Adminer entry point. The Cipi daemon writes this file and overwrites
 * any edit to it.
 *
 * Every request to the Adminer web tool runs this script. cipi-proxy sets the
 * CIPI_WEB_TOOL_LOGIN FastCGI param only on the one request that redeemed a
 * one-click login token; a request header can never set it (headers arrive as
 * HTTP_*). That request becomes Adminer's own login POST for the bound driver,
 * server, username and database, with an empty password, and the Cipi plugin
 * then lets this session, and only this session, in without a password. Any
 * other request, including a plain visit, sees Adminer's normal login form.
 *
 * adminer_object() replaces Adminer's adminer-plugins.php autoloading, so the
 * plugin set never depends on PHP-FPM's working directory.
 */
$cipiAuth = is_string($cipiLogin) ? json_decode($cipiLogin, true) : null;
if (
    is_array($cipiAuth)
    && isset($cipiAuth['driver'], $cipiAuth['server'], $cipiAuth['username'], $cipiAuth['db'])
    && is_string($cipiAuth['driver'])
    && is_string($cipiAuth['server'])
    && is_string($cipiAuth['username'])
    && is_string($cipiAuth['db'])
) {
    $_POST = array(
        'auth' => array(
            'driver' => $cipiAuth['driver'],
            'server' => $cipiAuth['server'],
            'username' => $cipiAuth['username'],
            'password' => '',
            'db' => $cipiAuth['db'],
        ),
    );
    define('CIPI_TOKEN_LOGIN', true);
}
unset($cipiLogin, $cipiAuth);

function adminer_object()
{
    require_once __DIR__ . '/cipi-adminer-plugin.php';
    return new \Adminer\Plugins(array(new CipiAdminerLogin()));
}

require __DIR__ . '/../../tools/adminer/adminer.php';
