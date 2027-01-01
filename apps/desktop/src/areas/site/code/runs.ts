/** The commands worth a click in the folder of a site. */
export interface RunGroup {
  name: string;
  commands: { name: string; run: string; /** What it destroys: asked before. */ loses?: string }[];
}

const BY_FRAMEWORK: Record<string, RunGroup> = {
  laravel: {
    name: "Artisan",
    commands: [
      { name: "Migrate the database", run: "php artisan migrate" },
      { name: "Start the database over, with seeds", run: "php artisan migrate:fresh --seed", loses: "Every table of the database of this site is deleted, with what is in it, and made again." },
      { name: "Clear every cache", run: "php artisan optimize:clear" },
      { name: "Work on the queue", run: "php artisan queue:work --tries=1" },
      { name: "Run the scheduler", run: "php artisan schedule:work" },
      { name: "List the routes", run: "php artisan route:list --except-vendor" },
      { name: "Tinker", run: "php artisan tinker" },
      { name: "Test", run: "php artisan test" },
    ],
  },
  wordpress: {
    name: "WP-CLI",
    commands: [
      { name: "List the plugins", run: "wp plugin list" },
      { name: "Update every plugin", run: "wp plugin update --all" },
      { name: "Update WordPress", run: "wp core update && wp core update-db" },
      { name: "Empty the cache", run: "wp cache flush" },
      { name: "Rebuild the permalinks", run: "wp rewrite flush" },
      { name: "Check the files of WordPress", run: "wp core verify-checksums" },
    ],
  },
  symfony: {
    name: "Console",
    commands: [
      { name: "Clear the cache", run: "php bin/console cache:clear" },
      { name: "Migrate the database", run: "php bin/console doctrine:migrations:migrate" },
      { name: "List the routes", run: "php bin/console debug:router" },
    ],
  },
};

function scriptsOf(text: string | null): string[] {
  try {
    const { scripts } = JSON.parse(text ?? "{}") as { scripts?: Record<string, unknown> };
    return Object.keys(scripts ?? {});
  } catch {
    return [];
  }
}
/** What Composer runs on its own is not for the user to run. */
const HOOK = /^(pre|post)-/;

/** Which program installs the packages of the front end. */
export function packager(names: readonly string[]): string {
  if (names.includes("pnpm-lock.yaml")) return "pnpm";
  if (names.includes("yarn.lock")) return "yarn";
  if (names.includes("bun.lock") || names.includes("bun.lockb")) return "bun";
  return "npm";
}

/** `names` are the files at the root of the site. */
export function runsOf(framework: string | null | undefined, composer: string | null, node: string | null, names: readonly string[]): RunGroup[] {
  const groups: RunGroup[] = [];
  const own = BY_FRAMEWORK[framework ?? ""];
  if (own) groups.push(own);
  const tool = packager(names);
  if (node !== null) {
    groups.push({
      name: tool,
      commands: [{ name: "Install", run: `${tool} install` }, ...scriptsOf(node).map((s) => ({ name: s, run: `${tool} run ${s}` }))],
    });
  }
  if (composer !== null) {
    groups.push({
      name: "Composer",
      commands: [
        { name: "Install", run: "composer install" },
        { name: "Update", run: "composer update" },
        ...scriptsOf(composer).filter((s) => !HOOK.test(s)).map((s) => ({ name: s, run: `composer run ${s}` })),
      ],
    });
  }
  return groups;
}
