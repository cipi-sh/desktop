# The Cipi suites

**Local → Suite** puts the packages of the Cipi suites into your sites, and lists the apps of the suites you can host on a server of yours.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/suite-dark.png">
  <img src="../screenshots/suite-light.png" alt="The Suite page: each package, the sites that have it, and a button to add it to another">
</picture>

## Packages for your sites

| Package | For | What it does |
|---|---|---|
| [Larapilot](https://larapilot.web.ap.it) | Laravel | Specs, backlog and quality gates for the AI agents that write the app |
| [Partitura](https://partitura.web.ap.it) | Symfony | The same, for Symfony |
| [Checkpoint](https://checkpoint.web.ap.it) | Laravel | A security scan of the code, the settings and the dependencies |
| [Cipi Agent](https://cipi.sh/docs/agent-install) | Laravel | Deploys from a webhook, a health check, and an MCP server for the app on its Cipi server |
| [Cipi Cache](https://cipi.sh/docs/page-cache) | PHP | Clears the pages Cipi keeps when your content changes |
| [Cipi SDK](https://cipi.sh/docs/php-sdk) | PHP | The Cipi API from PHP |
| [Boogle Client](https://github.com/andreapollastri/boogle-client) | Laravel | Sends the errors of the app to your Boogle |
| [Checkin Client](https://github.com/andreapollastri/checkin-client) | Laravel | Sign in to the app with your Checkin |
| [Cipi Cache for WordPress](https://cipi.sh/docs/page-cache) | WordPress | Clears the pages Cipi keeps when you publish |

**Add to site** offers the sites a package is for. The same is in the inspector of a site, under **Packages**, with what the site already has.

Cipi runs Composer on the PHP of the site, then the setup of the package, and shows the output as it comes. Larapilot, for one, is ready to use at the end: its files, its skills for the agents, and Laravel Boost told about them. Closing the window does not stop the work; **Last output** opens it again.

If a step fails, or you cancel, `composer.json` and `composer.lock` may already have changed. Look at them in [Git](git.md) before you go on.

### What a site has

Under **⋯** beside a package:

- its commands, such as **Check the setup** for Larapilot and Partitura, or **Scan** for Checkpoint;
- **Update**, within what `composer.json` allows;
- **Remove**. The files the package wrote stay. One that would stop the app from starting without the package is set aside with `.removed` after its name, and comes back if you install the package again.

**Open** goes to the page the package adds to the site, when it has one. **Set in .env** names what the package waits for, and disappears once it has a value.

A package that another one brought in has no **Remove**: it goes with the other.

### Good to know

- **Checkin Client** is not on Packagist. Cipi adds its Git repository to the `composer.json` of the project.
- **Boogle Client** needs Guzzle 7. On an app with Guzzle 8, Composer takes it back to 7.
- A package that needs a newer PHP than the site's says so. Change the [PHP of the site](php-versions.md) first.

## Apps for a server of yours

Mario, Johnny, Hub, Boogle, Hackly, IndieStats, Newsletter, Checkin and Studio run on your own server. **Website** says how to install each.

**Connect** opens the app's connector in **Servers → Providers**: paste its address and a token, and it sits beside your servers. See [Providers](providers.md).

## From the command line

[`cipi-local packages`](../cli/packages.md) does the same from a terminal, and [`cipi-cli`](tooling.md), the command line of your Cipi servers, installs from **Tooling**.
