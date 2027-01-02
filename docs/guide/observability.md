# Observability

How your sites are doing, in one page: what they were asked for and how long it
took, what went wrong, what they wrote in their logs, what waits in their queues
and what they do by themselves. It is in the side column of
[Local](desktop-app.md), under **Activity**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/observability-dark.png">
  <img src="../screenshots/observability-light.png" alt="Observability: the computer, the requests, the errors and the queues of every site">
</picture>

It is for **any site**, whatever it is made with. What every site has (requests,
errors, logs, the computer) is read the same way for all of them, and what
belongs to a framework is asked in the words of that framework. **Nothing is added
to your project**: no package, no table, no service provider.

At the top of the page you choose **All sites** or one of them, and how far back
to look: 5 minutes, an hour or a day. The choice stays as you move between the
tabs, and the next time you open the page.

| | Laravel | Symfony | WordPress | Another PHP site | Node, Go, Rust… |
|---|---|---|---|---|---|
| **Requests and times** | Yes | Yes | Yes | Yes | |
| **Queries, cache, calls to others** | Yes | Queries, calls | Calls | Queries through PDO, calls | |
| **Exceptions** | Yes | Yes | Yes | Yes | Errors in their log |
| **Logs** | Yes | Yes | With `WP_DEBUG_LOG` | Yes | Of their processes |
| **Queues** | Database, Redis | Messenger | Action Scheduler | | |
| **Schedule** | Yes | Scheduler | WP-Cron | | |

## Now

The state of things. The processor and the memory of the computer, with what
Cipi, its services, PHP and the processes of each site take of them. A line for
each site: how many requests, the usual time, the slow ones, those that failed.
Then the latest exceptions, the queues with something in them, the slow pages,
the queries that take the longest, the calls to other services and how often the
cache had the answer.

Click a site to look at it alone.

## Requests

With all the sites, a table to compare them, the slow pages and the heaviest
queries. With one site, each of its requests and what happened inside: this part
is [Insights](laravel-dumps.md), with its N+1s, its slow queries and the live
feed of `dump()`.

**Every site is recorded**, from the moment you install Cipi. It adds less than
a millisecond to a request (on a Laravel page with twelve queries, 11.25 ms in
place of 10.54 ms), keeps the last 24 hours, and never takes more than 2 GB. To leave
one out, choose it and press **Pause**. To record only the sites you choose,
open the settings of Insights (the sliders) and turn off **Record every site**.

## Exceptions

Each different error once, with how many times it happened and when, whichever
site it is of. Cipi reads them from the logs, so those that happened while it was closed
are there too.

An error opens with the steps that led to it. Those in your code are marked, and
those in the packages are closed away. A click on a step opens the file at its
line, in [the editor of Cipi](code-editor.md).

- **Ask the assistant** opens the chat of the site with the error already written.
- **Copy for an assistant** puts the same text on the clipboard.
- **See it in the log** shows what was written just before and just after.
- **Put it away** hides the error until it happens again.

> [!NOTE]
> A PHP site that is not a framework often writes its errors nowhere. Cipi has
> PHP write them, so they show up here and not only on the page. Add
> `log_errors = off` to the PHP settings of the site if you do not want it.

## Logs

Every log of the site in one list: Laravel and Symfony with a file a day or a
single one, the `debug.log` of WordPress, what the
[processes of the site](site-processes.md) say, and what PHP itself writes. Each
entry is one line that opens: the message, the data that came with it, the steps.

Choose the lowest level to see, search, or press **Follow** and leave it open
while you work. Older entries are read as you scroll, so a log of gigabytes
opens as fast as a small one. **Empty it** keeps the file and deletes what is inside.

## Queues

What waits, what is being done, what is for later and what failed, for each
queue. Cipi reads it from where the site keeps it (its database or its Redis),
with the same settings the site uses.

- **Nobody works on it**: there are jobs and no worker. **Start a worker** opens one in the terminal of the site. To have one always, add it to
  the [processes of the site](site-processes.md).
- A job that failed says why, and opens with the steps. **Try it again** and
  **Forget it** run the command of the framework, and show what it says.
- When the database of the site is off, Cipi says so and offers to start it.

| | Where the jobs are | Command of the worker |
|---|---|---|
| Laravel | `database` or `redis` | `php artisan queue:work`, or Horizon |
| Symfony | The Doctrine transport of Messenger | `php bin/console messenger:consume` |
| WordPress | The tables of Action Scheduler (WooCommerce has them) | WordPress itself, at each visit |

Queues kept by others (SQS, Beanstalkd, RabbitMQ) are named, and not read.

## Schedule

What each site says it does by itself, in words ("At 03:10, every day"), and in
how long. **Do it now** runs one and shows what it says.

On a server somebody starts them every minute. On your computer nobody does,
and the page tells you: **Start them at their time** keeps the scheduler open in
the terminal of the site.

To answer, Cipi asks the framework (`artisan schedule:list`,
`bin/console debug:scheduler`, WP-CLI), which starts the site for a moment.

## See also

- [Insights](laravel-dumps.md): what is inside a request, and the live feed.
- [Site processes](site-processes.md): a worker that starts with the site.
- [The code editor](code-editor.md): where the steps of an error open.
- [Configuration](../configuration.md#insights): which sites are recorded.
