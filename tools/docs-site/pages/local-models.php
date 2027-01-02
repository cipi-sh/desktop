<?php

return [
    'path' => '/docs/local-models/',
    'title' => 'AI models on your computer',
    'nav' => 'Local models',
    'description' => 'Run Claude Code and Codex with a coding model on your own Mac or Linux computer: free, offline, without sending your code anywhere. Cipi proposes the one your computer can run.',
    'lead' => 'Claude Code and Codex can think with a model that runs on your computer. It is free, it works on a train, and your code stays where it is.',
    'og' => ['title' => 'An assistant that {stays home}', 'kicker' => 'Docs · Write it'],
    'body' => function () { ?>
<?= film('local-ai') ?>
<h2 id="which">Cipi looks at your computer, and proposes one</h2>
<p><strong>Settings</strong> › <strong>Local models</strong> reads the chip, the memory and the graphics. For each model it says what there is to download, the memory it takes while it works and how fast it should be. <strong>Try its speed</strong> then measures it on yours.</p>
<?= table(['Your computer', 'What to start with'], [
    ['Mac with 8 GB, or an Intel chip', 'None. Cipi says so: a model that fits is not good enough for code'],
    ['Apple chip, 16 GB', 'MiMo V2.6 9B, for questions and small changes'],
    ['24 or 32 GB', 'gpt-oss 20B'],
    ['36 or 48 GB', 'Qwen3.6 35B, Flint 1.1, or Qwen3.8 27B on a Max'],
    ['64 GB', 'Qwen4 35B'],
    ['96 GB and more', 'Qwen3 Coder Next'],
    ['Linux, with a graphics card', 'By the memory of the card, from 12 GB'],
]) ?>

<h2 id="get">One click, and it is an account</h2>
<ol>
  <li><strong>Get it</strong> downloads the model, and <a href="https://ollama.com">Ollama</a>, which runs it, if you do not have it.</li>
  <li>In a conversation, open the menu with the name of the assistant and choose <strong>This computer</strong>.</li>
</ol>
<p>Claude Code or Codex has to be installed, and needs no account for this. Any other model of Ollama's library goes too: write its name, and Cipi says how large it is and whether it runs here before anything is downloaded.</p>

<h2 id="honest">What to expect</h2>
<p>It does well at explaining code, small changes and tests. It falls short of the models that run online, by far: for a feature across many files, or a bug that is hard to find, use one of those. You can change in the middle of a conversation.</p>
<p>The first answer is the slowest, because the model is loaded and reads its instructions. Cipi keeps those short, a quarter of what Claude Code says by itself, and after the first message only what is new is read.</p>
<?= callout('<p>A model takes its memory while it works, and gives it back 10 minutes after its last answer, or when you click <strong>Free it now</strong>.</p>') ?>
<?= guide('guide/local-models.md', 'The whole guide:') ?>
<?php },
];
