<?php

return [
    'path' => '/docs/api/',
    'title' => 'The API client',
    'nav' => 'API',
    'description' => 'An API client inside Cipi Desktop: finds the OpenAPI file of your local sites, imports Postman, sends requests over HTTPS on .test, checks answers and exports OpenAPI 3.1.',
    'lead' => 'Requests, collections, environments and checks, for the APIs you call and for the ones you write. It starts from your own sites, because it finds their APIs by itself.',
    'og' => ['title' => 'It finds {your API} by itself', 'kicker' => 'Docs · The rest of your day'],
    'body' => function () { ?>
<?= film('api') ?>
<h2 id="have">Start from what you have</h2>
<?= shot('api-found', 'The APIs found in the sites of this computer, each one ready to become a collection') ?>
<ul>
  <li>An <strong>OpenAPI or Swagger</strong> file, in the project or served by it: Scramble, L5-Swagger, Scribe and the like;</li>
  <li>the API of <strong>WordPress</strong>;</li>
  <li>the routes of <code>routes/api.php</code> in <strong>Laravel</strong>, when there is no file.</li>
</ul>
<p>Or paste something: an address, a <code>curl</code> command, an OpenAPI file, a Postman collection.</p>

<h2 id="send">Send</h2>
<p><kbd>⌘</kbd> <kbd>↵</kbd> (<kbd>Ctrl</kbd> <kbd>↵</kbd>), and your <code>.test</code> sites answer over HTTPS with nothing to set. Click a value of the answer to copy it, check it, or keep it for the next requests: the token of the sign-in, for example. <strong>Code</strong> gives the request as cURL, Laravel, PHP, JavaScript or Python.</p>

<h2 id="environments">Here, staging, live</h2>
<p><code>{{base_url}}</code> is a variable. An environment has other values for the same names, and you choose it at the top. The secret ones are in the keychain of this computer, and are never exported.</p>

<h2 id="checks">Checks</h2>
<p>Say what an answer has to be: its status, a header, a value, how long it takes. <strong>Run all of it</strong> sends the collection in order and says what passed. One that comes from OpenAPI is also compared with what its file promises.</p>

<h2 id="out">Take it elsewhere</h2>
<p><strong>Export</strong> writes OpenAPI 3.1 or Postman. Requests written by hand become the description of your API this way, which is a good start for the documentation.</p>
<?= guide('guide/api.md', 'The whole guide:') ?>
<?php },
];
