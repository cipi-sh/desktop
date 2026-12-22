<?php

// The host of cipi/connectors as Cipi Desktop runs it: what its
// bin/cipi-connectors does, with these differences.
//
// - "defaults" gives the values a form starts with for a row, which that
//   program leaves out because most of them are closures of the row.
// - What PHP keeps in order in an array with keys (the choices of a field, the
//   facts of a page) is a list here: a JSON object does not keep it.
// - The row of a list, which the app only passes back, is a string: its
//   numbers may be too large for a webview.
// - A date says when it was, besides how long ago.
//
// Cipi passes this file as code, with the folder of the package as the only
// argument. Requests and answers are lines on standard input and output.

$dir = $argv[1];
require $dir.'/vendor/autoload.php';
require $dir.'/bin/bootstrap.php';

$json = fn (mixed $value, int $flags = 0): string => (string) json_encode($value, $flags | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);

$choices = function (mixed $options): array {
    $out = [];
    foreach ((array) $options as $value => $label) {
        $out[] = ['value' => (string) $value, 'label' => is_scalar($label) ? (string) $label : (string) $value];
    }

    return $out;
};

$fields = fn (array $fields): array => array_map(
    fn (array $field) => [...$field, 'options' => $field['options'] === null ? null : $choices($field['options'])],
    $fields,
);

$actions = fn (array $actions): array => array_map(
    fn (array $action) => [...$action, 'fields' => $fields($action['fields'])],
    $actions,
);

$facts = function (array $values) use ($json): array {
    $lines = [];
    foreach ($values as $label => $value) {
        $lines[] = [
            'label' => is_int($label) ? '' : (string) $label,
            'value' => match (true) {
                is_bool($value) => $value ? 'yes' : 'no',
                is_scalar($value), $value === null => (string) $value,
                default => $json($value),
            },
        ];
    }

    return $lines;
};

$block = fn (string $title, mixed $body): array => [
    'title' => $title,
    'lines' => is_array($body) ? $facts($body) : null,
    'text' => is_scalar($body) ? (string) $body : null,
];

$info = function (mixed $answer) use ($block): array {
    $blocks = [];
    foreach ((array) $answer as $title => $body) {
        $blocks[] = $block((string) $title, $body);
    }

    return $blocks;
};

$outcome = function (array $answer) use ($block, $json): array {
    if (array_key_exists('opens', $answer) || ($answer['data'] ?? null) === null) {
        return $answer;
    }
    $data = $answer['data'];
    $flat = is_array($data) && ! array_is_list($data) && array_filter($data, 'is_array') === [];
    $answer['data'] = $block('', is_array($data) && ! $flat ? $json($data, JSON_PRETTY_PRINT) : $data);

    return $answer;
};

$rows = function (array $params, array $rows) use ($json): array {
    $section = Cipi\Connectors\Connectors::find((string) $params['connector'])?->section((string) ($params['section'] ?? ''));
    $dates = array_filter($section->columns ?? [], fn ($column) => $column->format === 'date');
    foreach ($rows as &$row) {
        foreach ($dates as $column) {
            $value = $column->value($row['row']);
            $row['cells'][$column->name]['title'] = is_scalar($value) ? (string) $value : null;
        }
        $row['row'] = $json($row['row']);
    }

    return $rows;
};

$adapt = fn (string $method, array $params, mixed $result): mixed => match ($method) {
    'catalog' => array_map(fn (array $c) => [...$c, 'fields' => $fields($c['fields'])], $result),
    'sections' => array_map(fn (array $s) => [
        ...$s,
        'actions' => $actions($s['actions']),
        'toolbar' => $actions($s['toolbar']),
        'filters' => $fields($s['filters']),
    ], $result),
    'options' => $choices($result),
    'list' => $result['kind'] === 'info'
        ? ['kind' => 'info', 'info' => $info($result['info'] ?? [])]
        : [...$result, 'rows' => $rows($params, $result['rows'])],
    'run', 'poll' => $outcome($result),
    default => $result,
};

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

$host = new Cipi\Connectors\Host\Host;

while (($line = fgets(STDIN)) !== false) {
    $request = json_decode($line, true);
    if (! is_array($request)) {
        continue;
    }
    $method = (string) ($request['method'] ?? '');
    if (is_string($request['params']['row'] ?? null)) {
        $request['params']['row'] = json_decode($request['params']['row'], true);
    }
    try {
        $answer = $method === 'defaults'
            ? ['id' => $request['id'] ?? null, 'result' => $defaults((array) ($request['params'] ?? []))]
            : $host->handle($request);
        if (array_key_exists('result', $answer)) {
            $answer['result'] = $adapt($method, (array) ($request['params'] ?? []), $answer['result']);
        }
    } catch (Throwable $e) {
        $answer = ['id' => $request['id'] ?? null, 'error' => ['message' => $e->getMessage(), 'kind' => 'unexpected']];
    }

    fwrite(STDOUT, $json($answer)."\n");
    fflush(STDOUT);
}
