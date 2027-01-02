import { computed, reactive } from "vue";

import { t } from "@/i18n";
import type { SiteBasicsForm } from "@/composables/useSiteBasics";
import { composerBase, type StarterContext, type StarterModel } from "@/composables/useSiteStarters";
import type { SymfonyDatabase, SymfonyKind, SymfonyOptions } from "@/ipc/types";
import { comparePhpVersions } from "@/lib/phpVersion";

/** The daemon's phase names for a Symfony create job, in order. */
const PHASES = ["Preflight", "Provisioning database", "Scaffolding", "Installing packages", "Configuring", "Registering", "Done"];

/** The branch with long-term support, and the PHP it starts from. */
export const SYMFONY_LTS = { version: "7.4", minPhp: "8.2" };
/** The PHP of the branches after it. With an older one the newest is the LTS. */
const NEWEST_MIN_PHP = "8.4";

/** What a kind is made with, as `symfony.rs` has it. */
const PACKS: Record<SymfonyKind, string | null> = { web: "webapp", api: "api", minimal: null };

export const SYMFONY_DATABASE_LABELS: Record<SymfonyDatabase, string> = {
  sqlite: "SQLite",
  postgres: "PostgreSQL",
  mysql: "MySQL",
  mariadb: "MariaDB",
};

/**
 * The Symfony starter: what it is going to be (pages, an API, or the skeleton
 * alone), the version, the database Doctrine is given, and Git. It needs PHP
 * and Composer, and not the Symfony CLI.
 */
export function useSymfonyStarter(basics: SiteBasicsForm, ctx: StarterContext) {
  const form = reactive({
    kind: "web" as SymfonyKind,
    version: "",
    database: "sqlite" as SymfonyDatabase | "later",
    git: true,
  });
  const base = composerBase({ id: "symfony", label: "Symfony", minPhp: SYMFONY_LTS.minPhp }, basics, ctx);

  const hasDatabase = computed(() => PACKS[form.kind] !== null);
  const usesService = computed(() => hasDatabase.value && form.database !== "sqlite" && form.database !== "later");
  /** With an older PHP there is only one version to start from. */
  const choosesVersion = computed(() => basics.php !== "" && comparePhpVersions(basics.php, NEWEST_MIN_PHP) >= 0);
  const version = computed(() => (choosesVersion.value && form.version ? form.version : null));

  function buildOptions(): SymfonyOptions {
    return {
      kind: form.kind,
      ...(version.value ? { version: version.value } : {}),
      ...(hasDatabase.value && form.database !== "later" ? { database: form.database } : {}),
      git: form.git,
    };
  }

  /** Every command the job will run, in order, for the "What Cipi will do" strip. */
  const commands = computed(() => {
    const name = basics.name.trim().toLowerCase() || "name";
    const pack = PACKS[form.kind];
    return [
      `composer create-project symfony/skeleton ${name}${version.value ? ` ${version.value}.*` : ""}`,
      ...(pack ? [`composer require ${pack}`] : []),
    ];
  });

  const model: StarterModel = {
    ...base,
    get noPhpText() {
      return base.noPhpText;
    },
    get prereqSummary() {
      return base.prereqSummary;
    },
    get phases() {
      return PHASES.filter((p) => (p !== "Provisioning database" || usesService.value) && (p !== "Installing packages" || PACKS[form.kind] !== null));
    },
    buildSpec: () => ({
      name: basics.name.trim(),
      parent_dir: basics.location,
      php: basics.php,
      secure: basics.secure,
      framework: { framework: "symfony", options: buildOptions() },
    }),
    doneSummary: computed(() =>
      [
        `Symfony${version.value ? ` ${version.value}` : ""}`,
        t(`siteCreate.symfony.${form.kind}`),
        hasDatabase.value && form.database !== "later" ? SYMFONY_DATABASE_LABELS[form.database] : null,
        `PHP ${basics.php}`,
      ]
        .filter((p): p is string => p !== null)
        .join(" · "),
    ),
    reset(): void {
      form.kind = "web";
      form.version = "";
      form.database = "sqlite";
      form.git = true;
    },
  };

  return Object.assign(model, { form, hasDatabase, usesService, choosesVersion, commands });
}

/** The Symfony starter as the New site dialog holds it. */
export type SymfonyStarter = ReturnType<typeof useSymfonyStarter>;
