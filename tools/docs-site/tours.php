<?php

/**
 * The product tour, a film for each chapter, played on the interface itself (site/tour/app/), not on pictures of it, so whoever
 * watches can take the mouse at any moment. assets/tour.js plays them; `node tools/docs-site/tours.mjs` runs them
 * all and says which step no longer finds what it looks for.
 *
 * A tour: title, sub, route (where it starts), shot (the picture shown before it starts), and its steps:
 *
 *   say    the caption
 *   on     where the cursor goes        #id  a data-testid      =Text  exactly that text
 *   do     click · type · drag          ~Text  that text inside        @css  a CSS selector
 *   text   what is typed                #id~Text  an id that has it     #id>Text  exactly that text, inside an id
 *   to     where a drag ends
 *   look   what the camera looks at, when it is not where the cursor is
 *   zoom   1 is the whole window
 *   until  what has to be there before the next step
 *   ms     how long the step lasts
 */

return [
    'setup' => [
        'title' => 'Set up a site',
        'sub' => 'What it is missing, in one go',
        'route' => '/sites',
        'shot' => 'site-setup',
        'steps' => [
            ['say' => 'You cloned a project this morning. Here it is, among your other sites.', 'on' => '=crm.test', 'zoom' => 1.18, 'ms' => 3000],
            ['say' => 'Open it: its PHP, its Node, its certificate.', 'on' => '=crm.test', 'do' => 'click', 'until' => '~Set up with the wizard', 'ms' => 3200],
            ['say' => 'Cipi has read the project, and knows what it is missing.', 'on' => '=Set up with the wizard', 'do' => 'click', 'until' => '#setup-start', 'look' => '#setup-steps', 'zoom' => 1.2, 'ms' => 4200],
            ['say' => 'You decide what it does. The queue can run only while you use the site.', 'on' => '#setup-queue', 'zoom' => 1.43, 'ms' => 3800],
            ['say' => 'Then it is one button.', 'on' => '#setup-start', 'do' => 'click', 'zoom' => 1.22, 'ms' => 1900],
            ['say' => 'Packages, .env, mail, queue, styles: one after the other, and you can go and do something else.', 'look' => '#setup-steps', 'zoom' => 1.18, 'ms' => 7000],
        ],
    ],
    'code' => [
        'title' => 'Write the code',
        'sub' => 'An editor, and an assistant beside it',
        'route' => '/sites/crm/code?path=app/Services/InvoiceMailer.php',
        'shot' => 'site-code',
        'steps' => [
            ['say' => 'The files of the site, without leaving Cipi.', 'on' => '#file-tree~InvoiceMailer.php', 'look' => '#file-tree', 'zoom' => 1.14, 'ms' => 2800],
            ['say' => 'Say what you need. It is Claude Code, Codex or Cursor, with the account you already have.', 'on' => '#chat-field', 'do' => 'type', 'text' => 'Send invoices in copy to the accounting address', 'zoom' => 1.36, 'ms' => 4600],
            ['say' => 'It reads the code first…', 'on' => '#chat-send', 'do' => 'click', 'until' => '#allow', 'look' => '#chat-panel', 'zoom' => 1.32, 'ms' => 3600],
            ['say' => '…and asks before it runs something.', 'on' => '#allow', 'do' => 'click', 'until' => '#chat-changes', 'zoom' => 1.36, 'ms' => 4200],
            ['say' => 'What it changed is listed, and one click undoes it.', 'on' => '#chat-changes', 'zoom' => 1.36, 'ms' => 3600],
        ],
    ],
    'slow' => [
        'title' => 'Find the slow query',
        'sub' => 'The N+1, with its file and its line',
        'route' => '/observe/requests?site=acme-shop',
        'shot' => 'insights-requests',
        'steps' => [
            ['say' => 'You used the site for an hour. Cipi timed every request, with nothing added to the project.', 'on' => '~Requests 1,846', 'zoom' => 1.11, 'ms' => 3600],
            ['say' => 'Five things are wrong, and it says which.', 'on' => '~Issues 5', 'do' => 'click', 'until' => '#issue-list', 'look' => '#issue-list', 'zoom' => 1.22, 'ms' => 3400],
            ['say' => 'This one asks for the same rows forty-eight times.', 'on' => '~select * from "order_items" where', 'look' => '#issue-list', 'zoom' => 1.36, 'ms' => 2600],
            ['say' => 'Open the request, and there it is: 164 of its 318 milliseconds.', 'on' => '~select * from "order_items" where', 'do' => 'click', 'until' => '#timeline', 'look' => '#timeline', 'zoom' => 1.32, 'ms' => 4600],
        ],
    ],
    'online' => [
        'title' => 'Bring the database here',
        'sub' => 'The real one, without the people',
        'route' => '/sites/crm/online',
        'shot' => 'site-online',
        'steps' => [
            ['say' => 'What is here, what is on GitHub, what is online: side by side.', 'on' => '#stop-online', 'look' => '#journey', 'zoom' => 1.36, 'ms' => 3600],
            ['say' => 'And the next thing to do, so that they are the same again.', 'on' => '#next-step', 'look' => '#next', 'zoom' => 1.36, 'ms' => 3000],
            ['say' => 'A bug that happens only with real data? Bring the database here.', 'on' => '#bring-start', 'do' => 'click', 'until' => '#bring-anonymous', 'look' => '#bring', 'zoom' => 1.25, 'ms' => 3400],
            ['say' => 'Names, emails and phones become invented ones on the server, before they leave it.', 'on' => '#bring-anonymous', 'zoom' => 1.4, 'ms' => 4000],
            ['say' => 'Nothing changes online.', 'on' => '#bring-go', 'do' => 'click', 'look' => '#bring', 'zoom' => 1.25, 'ms' => 5200],
        ],
    ],
    'api' => [
        'title' => 'Call an API',
        'sub' => 'Found in your sites by itself',
        'route' => '/api',
        'shot' => 'api',
        'steps' => [
            ['say' => 'Cipi looks in your sites, and finds the API they describe.', 'on' => '#found', 'look' => '#found', 'zoom' => 1.25, 'ms' => 3400],
            ['say' => 'Each one becomes a collection, with its addresses and its sign-in.', 'on' => '#tree-row~CRM API', 'do' => 'click', 'until' => '#tree-row~Customers', 'zoom' => 1.25, 'ms' => 2400],
            ['say' => 'Open a folder…', 'on' => '#tree-row~Customers', 'do' => 'click', 'until' => '#tree-row~List customers', 'zoom' => 1.25, 'ms' => 1800],
            ['say' => '…pick a request…', 'on' => '#tree-row~List customers', 'do' => 'click', 'until' => '#send', 'zoom' => 1.14, 'ms' => 2000],
            ['say' => '…and send it. The answer, its time, and the checks you wrote.', 'on' => '#send', 'do' => 'click', 'until' => '~200 OK', 'zoom' => 1.07, 'ms' => 4200],
        ],
    ],
    'plan' => [
        'title' => 'From an idea to a board',
        'sub' => 'Write it, draw it, have it done',
        'route' => '/brief/portal',
        'shot' => 'brief',
        'steps' => [
            ['say' => 'A project starts here: what it is, who it is for, what stays out.', 'on' => '#brief-what-it-is', 'zoom' => 1.22, 'ms' => 3400],
            ['say' => 'Draw how it works.', 'on' => '#brief-drawing-card', 'do' => 'click', 'until' => '#draw-canvas', 'look' => '#draw-canvas', 'zoom' => 1.11, 'ms' => 4200],
            ['say' => 'What it must do becomes a list of tasks.', 'on' => '=Tasks', 'do' => 'click', 'until' => '#board', 'ms' => 3200],
            ['say' => 'Do them yourself, or let the assistant work through the backlog.', 'on' => '#board-onward', 'do' => 'click', 'until' => '#board-now', 'zoom' => 1.07, 'ms' => 4200],
            ['say' => 'It takes one, reads the brief, and leaves it under “To check”. You have the last word.', 'on' => '#column-review', 'look' => '#board', 'ms' => 5200],
        ],
    ],
    'security' => [
        'title' => 'What is not safe',
        'sub' => 'Your sites, looked at all day long',
        'route' => '/security',
        'shot' => 'security',
        'steps' => [
            ['say' => 'Packages with known holes, keys written in the code, settings left open. In every site.', 'on' => '#totals', 'look' => '#totals', 'zoom' => 1.18, 'ms' => 3800],
            ['say' => 'The worst come first.', 'on' => '=SQL put together from a variable', 'do' => 'click', 'until' => '#finding-checkpoint/sql', 'zoom' => 1.14, 'ms' => 3000],
            ['say' => 'The line, why it matters, and what to do about it.', 'on' => '@[data-testid="finding-checkpoint/sql"] button', 'do' => 'click', 'until' => '#open-file', 'look' => '#finding-checkpoint/sql', 'zoom' => 1.36, 'ms' => 4600],
            ['say' => 'Fix it yourself, or ask the assistant.', 'on' => '#ask', 'zoom' => 1.43, 'ms' => 2800],
        ],
    ],
    'images' => [
        'title' => 'Cut out a picture',
        'sub' => 'And make the heavy ones light',
        'route' => '/images/site/crm',
        'shot' => 'images',
        'steps' => [
            ['say' => 'The pictures of a site, the heaviest first.', 'on' => '~mug-green.jpg', 'look' => '~mug-green.jpg', 'zoom' => 1.25, 'ms' => 2800],
            ['say' => 'Open one.', 'on' => '#picture-storage/app/public/products/mug-green.jpg', 'do' => 'click', 'until' => '#tab-cut', 'ms' => 2200],
            ['say' => 'Crop, colours, effects. Or cut it out…', 'on' => '#tab-cut', 'do' => 'click', 'until' => '#cut', 'zoom' => 1.18, 'ms' => 2200],
            ['say' => '…on this computer: the picture is not sent anywhere.', 'on' => '#cut', 'do' => 'click', 'until' => '#put-back', 'look' => '#stage', 'ms' => 4400],
        ],
    ],
    'ssh' => [
        'title' => 'Into a server',
        'sub' => 'Each one by its name',
        'route' => '/ssh',
        'shot' => 'terminal',
        'steps' => [
            ['say' => 'Your servers, by client and by name. The red ones are in production.', 'on' => '~deploy@web1.harbourbooks', 'zoom' => 1.22, 'ms' => 3200],
            ['say' => 'One click, and the key comes from your passwords.', 'on' => '=Web 1', 'do' => 'click', 'until' => '=Open terminal', 'ms' => 2400],
            ['say' => 'Here you are.', 'on' => '=Open terminal', 'do' => 'click', 'until' => '#ssh-session', 'look' => '#ssh-session', 'zoom' => 1.11, 'ms' => 4200],
            ['say' => 'Split it, look at the files, keep the commands you type every time.', 'on' => '@[aria-label="Split to the right"]', 'do' => 'click', 'zoom' => 1.07, 'ms' => 3400],
        ],
    ],
    'database' => [
        'title' => 'Into a database',
        'sub' => 'Local, or through SSH',
        'route' => '/databases',
        'shot' => 'database',
        'steps' => [
            ['say' => 'The databases of this computer are there already. The others go through SSH.', 'on' => '#db-local', 'zoom' => 1.22, 'ms' => 3200],
            ['say' => 'This one is the shop, in production: it opens read-only.', 'on' => '=Shop database', 'do' => 'click', 'until' => '#connection-detail', 'ms' => 2400],
            ['say' => 'Here are its tables, with what each one weighs.', 'on' => '#connection-detail>Open', 'do' => 'click', 'until' => '#schema-tree', 'ms' => 3000],
            ['say' => 'Filter, follow a key to its row, export. What you change is shown to you as SQL before it runs.', 'on' => '#schema-tree>orders', 'do' => 'click', 'until' => '#grid', 'look' => '#grid', 'zoom' => 1.08, 'ms' => 5200],
        ],
    ],
    'diagram' => [
        'title' => 'See how a database is made',
        'sub' => 'Its tables, and what ties them',
        'route' => '/sites/crm/database',
        'shot' => 'diagram',
        'steps' => [
            ['say' => 'Each site has its database in its own page, already open.', 'on' => '#schema-tree', 'look' => '#schema-tree', 'zoom' => 1.16, 'ms' => 3000],
            ['say' => 'Draw it: the tables, their columns, and a line for each tie.', 'on' => '=Diagram', 'do' => 'click', 'until' => '#diagram', 'look' => '#diagram', 'zoom' => 1.07, 'ms' => 4200],
            ['say' => 'Who has a coupon? Look for it.', 'on' => '#diagram-find', 'do' => 'type', 'text' => 'coupon', 'until' => '#diagram-only', 'zoom' => 1.18, 'ms' => 3200],
            ['say' => 'And leave only those. Move them, then export or print what you see.', 'on' => '#diagram-only', 'do' => 'click', 'look' => '#diagram', 'zoom' => 1.1, 'ms' => 4200],
        ],
    ],
    'watch' => [
        'title' => 'How are the sites?',
        'sub' => 'Errors, logs, queues, all in one page',
        'route' => '/observe/now',
        'shot' => 'observability',
        'steps' => [
            ['say' => 'Every site at a glance, whatever it is made with. Nothing was added to any of them.', 'on' => '~acme-shop.test', 'zoom' => 1.14, 'ms' => 3800],
            ['say' => 'What went wrong? Each error is here once, with how many times.', 'on' => '=Exceptions', 'do' => 'click', 'until' => '~PaymentRefused', 'zoom' => 1.16, 'ms' => 3600],
            ['say' => 'Open it: its steps, and the line of your code.', 'on' => '~PaymentRefused', 'do' => 'click', 'zoom' => 1.14, 'ms' => 4400],
            ['say' => 'The logs of all the sites, in one place.', 'on' => '=Logs', 'do' => 'click', 'zoom' => 1.1, 'ms' => 3600],
            ['say' => 'And the queues: what waits, and what failed.', 'on' => '=Queues', 'do' => 'click', 'zoom' => 1.14, 'ms' => 3600],
        ],
    ],
    'local-ai' => [
        'title' => 'A model of your own',
        'sub' => 'Free, offline, and the code stays here',
        'route' => '/general/local-models',
        'shot' => 'local-models',
        'steps' => [
            ['say' => 'Cipi looks at your computer: this one can run a coding model.', 'on' => '#this-computer', 'zoom' => 1.22, 'ms' => 3600],
            ['say' => 'It says which is the best for it, and what it takes.', 'on' => '#model-flint-1.1:40b-a2b', 'zoom' => 1.24, 'ms' => 3800],
            ['say' => 'One click gets it. You can go and do something else.', 'on' => '#get-flint-1.1:40b-a2b', 'do' => 'click', 'look' => '#model-flint-1.1:40b-a2b', 'zoom' => 1.24, 'ms' => 7600],
            ['say' => 'From now on Claude Code and Codex can think with it, and nobody else reads your code.', 'on' => '#how-to-use', 'zoom' => 1.2, 'ms' => 4200],
        ],
    ],
    'docs' => [
        'title' => 'Write how it works',
        'sub' => 'Pages that live with the code',
        'route' => '/docs/portal/bookings',
        'shot' => 'docs',
        'steps' => [
            ['say' => 'The documentation of a project, in a folder of the project. It is committed with the code.', 'on' => '#page-tree', 'look' => '#page-tree', 'zoom' => 1.22, 'ms' => 3600],
            ['say' => 'This page is about two files of the code, and they changed since. Cipi tells you.', 'on' => '#doc-behind', 'zoom' => 1.36, 'ms' => 4000],
            ['say' => 'Write as you read: headings, tables, drawings.', 'on' => '#doc-edit', 'do' => 'click', 'zoom' => 1.07, 'ms' => 3800],
        ],
    ],
    'agent' => [
        'title' => 'Ask about everything',
        'sub' => 'One assistant, all your projects',
        'route' => '/agent',
        'shot' => 'agent',
        'steps' => [
            ['say' => 'It can read all your projects, or only the ones you choose.', 'on' => '#agent-reach', 'zoom' => 1.22, 'ms' => 3000],
            ['say' => 'Ask what you would ask a colleague.', 'on' => '=What is left to do, project by project?', 'do' => 'click', 'zoom' => 1.14, 'ms' => 2600],
            ['say' => 'It goes and looks.', 'on' => '#chat-send', 'do' => 'click', 'until' => '#chat-items', 'look' => '#chat-items', 'zoom' => 1.14, 'ms' => 6000],
        ],
    ],
    'mcp' => [
        'title' => 'Give it your tools',
        'sub' => 'MCP servers, yours too',
        'route' => '/sites/crm/settings?part=mcp',
        'shot' => 'mcp',
        'steps' => [
            ['say' => 'An assistant knows the code. The rest, you give it: here is what it has in this project.', 'look' => '#mcp-panel', 'zoom' => 1.12, 'ms' => 4000],
            ['say' => 'Add one: paste it, or pick one that is well known.', 'on' => '#mcp-add-open', 'do' => 'click', 'until' => '#mcp-folder', 'look' => '#mcp-add', 'zoom' => 1.12, 'ms' => 3800],
            ['say' => 'Or choose the folder of a server you are writing.', 'on' => '#mcp-folder', 'do' => 'click', 'until' => '#mcp-save', 'zoom' => 1.3, 'ms' => 2800],
            ['say' => 'Cipi has found out how to start it. Have it only here, in every project, or for the whole team.', 'look' => '#mcp-form', 'zoom' => 1.24, 'ms' => 4400],
            ['say' => 'It starts, and shows its tools. Claude Code, Codex and Cursor all have it now.', 'on' => '#mcp-save', 'do' => 'click', 'until' => '#mcp-done', 'look' => '~It works', 'zoom' => 1.2, 'ms' => 4400],
            ['say' => 'What holds for every project can be turned off where you do not need it.', 'on' => '#mcp-done', 'do' => 'click', 'until' => '#mcp-stock-levels', 'look' => '#mcp-group-all', 'zoom' => 1.2, 'ms' => 4200],
        ],
    ],
    'new' => [
        'title' => 'Start a new project',
        'sub' => 'Laravel, WordPress and others',
        'route' => '/sites',
        'shot' => 'new-site',
        'steps' => [
            ['say' => 'A new project begins here, and there is nothing to install first.', 'on' => '=New site', 'do' => 'click', 'until' => '~Start from', 'zoom' => 1.14, 'ms' => 2900],
            ['say' => 'Laravel in PHP, Rust or Go. WordPress with its administrator ready. Or a folder you have.', 'on' => '=Laravel', 'look' => '~Start from', 'zoom' => 1.22, 'ms' => 3400],
            ['say' => 'A name…', 'on' => '@[role=dialog] input:not([type=hidden])', 'do' => 'type', 'text' => 'bakery', 'look' => '@[role=dialog]', 'zoom' => 1.29, 'ms' => 2600],
            ['say' => '…how you want it…', 'on' => '~Next: Options', 'do' => 'click', 'until' => '~Create site', 'zoom' => 1.1, 'ms' => 3000],
            ['say' => '…and it is made: the code, its database, and its address.', 'on' => '~Create site', 'do' => 'click', 'zoom' => 1.1, 'ms' => 7000],
        ],
    ],
    'services' => [
        'title' => 'A database, without Docker',
        'sub' => 'MySQL, PostgreSQL, Redis and others',
        'route' => '/services',
        'shot' => 'services',
        'steps' => [
            ['say' => 'Each service is a program of this computer, and answers to this computer only.', 'on' => '=MySQL', 'zoom' => 1.14, 'ms' => 3200],
            ['say' => 'Open one: its databases, and the lines of the .env, ready to copy.', 'on' => '=MySQL', 'do' => 'click', 'ms' => 4200],
        ],
    ],
    'mail' => [
        'title' => 'Read the mail you sent',
        'sub' => 'Caught here, never delivered',
        'route' => '/mail',
        'shot' => 'mail',
        'steps' => [
            ['say' => 'What your sites send stops here, and reaches nobody.', 'on' => '=Reset your password', 'zoom' => 1.15, 'ms' => 3200],
            ['say' => 'You read it as they would have. The button works, too.', 'on' => '=Reset your password', 'do' => 'click', 'until' => '#reader-subject', 'ms' => 3800],
            ['say' => 'And what it is made of, when something is out of place.', 'on' => '=HTML', 'do' => 'click', 'look' => '#mail-reader-body', 'ms' => 3600],
        ],
    ],
    'share' => [
        'title' => 'Show it to a client',
        'sub' => 'A public address, while you need it',
        'route' => '/integrations',
        'shot' => 'share',
        'steps' => [
            ['say' => '“Can I see it?” Yes, in a moment.', 'on' => '#open-share', 'do' => 'click', 'until' => '#share-submit', 'zoom' => 1.1, 'ms' => 2900],
            ['say' => 'Choose the site…', 'on' => '=Choose a site…', 'do' => 'click', 'until' => '@[role=listbox]', 'zoom' => 1.15, 'ms' => 2000],
            ['say' => '…and how: Cloudflare needs no account, ngrok and zrok use yours.', 'on' => '@[role=option]:nth-of-type(2), [role=listbox] li:nth-child(2)', 'do' => 'click', 'zoom' => 1.15, 'ms' => 2600],
            ['say' => 'Send them the address. Close it when the call is over, and nobody gets in any more.', 'on' => '#share-submit', 'do' => 'click', 'zoom' => 1.08, 'ms' => 5600],
        ],
    ],
    'git' => [
        'title' => 'Commit what you did',
        'sub' => 'And only that',
        'route' => '/git',
        'shot' => 'git',
        'steps' => [
            ['say' => 'Every repository, and what each one is waiting for.', 'on' => '#repository-row~Sites/crm', 'look' => '#repository-row~Sites/crm', 'zoom' => 1.1, 'ms' => 3400],
            ['say' => 'Seven files changed in this one. Two are ready.', 'on' => '#repository-row~Sites/crm', 'do' => 'click', 'until' => '#diff-lines', 'ms' => 3000],
            ['say' => 'Take a file, or a piece of it.', 'on' => '#file-list>InvoiceMailer.php', 'do' => 'click', 'zoom' => 1.1, 'ms' => 3000],
            ['say' => 'Say what it is. If a key or a password is in there, Cipi stops you first.', 'on' => '#commit-subject', 'do' => 'type', 'text' => 'Remind customers of unpaid invoices', 'zoom' => 1.25, 'ms' => 4600],
        ],
    ],
    'toolbox' => [
        'title' => 'Paste it, and see',
        'sub' => 'It knows which tool reads it',
        'route' => '/toolbox',
        'shot' => 'toolbox',
        'steps' => [
            ['say' => 'A token, a cron line, a date, a curl command: paste it.', 'on' => '#toolbox-box', 'do' => 'type', 'text' => '*/15 9-18 * * 1-5', 'zoom' => 1.29, 'ms' => 4200],
            ['say' => 'Cipi knows what it is, and which tool reads it.', 'on' => '=See what it means and when it runs', 'zoom' => 1.22, 'ms' => 2200],
            ['say' => 'When it runs, in words and on the clock. Nothing you paste leaves this computer.', 'on' => '=See what it means and when it runs', 'do' => 'click', 'zoom' => 1.1, 'ms' => 4600],
        ],
    ],
];
