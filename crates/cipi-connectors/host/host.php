<?php

// The host of cipi/connectors as Cipi Desktop runs it: what its
// bin/cipi-connectors does, and one method more. "defaults" gives the values a
// form starts with for a row, which that program leaves out because most of
// them are closures of the row.
//
// Cipi passes this file as code, with the folder of the package as the only
// argument. Requests and answers are lines on standard input and output.

$dir = $argv[1];
require $dir.'/vendor/autoload.php';
require $dir.'/bin/bootstrap.php';

$host = new Cipi\Connectors\Host\Host;

$defaults = function (array $params): object {
    $connector = Cipi\Connectors\Connectors::find((string) ($params['connector'] ?? ''));
    $section = $connector?->section((string) ($params['section'] ?? ''));
    $key = (string) ($params['action'] ?? '');
    $action = ($params['toolbar'] ?? false) ? $section?->toolbarAction($key) : $section?->action($key);
    $row = is_array($params['row'] ?? null) ? $params['row'] : [];
    $values = [];
    foreach ($action?->fields ?? [] as $field) {
        $values[$field->name] = $field->defaultFor($row);
    }

    return (object) $values;
};

while (($line = fgets(STDIN)) !== false) {
    $request = json_decode($line, true);
    if (! is_array($request)) {
        continue;
    }
    if (($request['method'] ?? null) === 'defaults') {
        try {
            $answer = ['id' => $request['id'] ?? null, 'result' => $defaults((array) ($request['params'] ?? []))];
        } catch (Throwable $e) {
            $answer = ['id' => $request['id'] ?? null, 'error' => ['message' => $e->getMessage(), 'kind' => 'unexpected']];
        }
    } else {
        $answer = $host->handle($request);
    }

    fwrite(STDOUT, json_encode($answer, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)."\n");
    fflush(STDOUT);
}
