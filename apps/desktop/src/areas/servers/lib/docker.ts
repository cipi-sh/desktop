import type { Tone } from "../ui/Status.vue";

export interface Port {
  container: number;
  host: number;
  address: string;
  service?: string;
}
export interface Box {
  service: string;
  image: string | null;
  build?: boolean;
  status?: string;
}
export interface DockerService {
  name: string;
  kind?: "preset" | "image" | "project";
  status: string;
  image: string | null;
  preset: string | null;
  app: string | null;
  ports: Port[];
  memory: string;
  cpus: string;
  created_at?: string;
  updated_at?: string | null;
  source?: { type: "git" | "compose"; url?: string; branch?: string; file?: string };
  containers?: Box[];
}
export interface Docker {
  installed: boolean;
  version?: string | null;
  services?: DockerService[];
  registries?: string[];
}
export interface Preset {
  name: string;
  image: string;
  ports: number[];
  description?: string;
}

export function dockerTone(status: string): Tone {
  if (status === "running") return "ok";
  if (["partial", "restarting", "paused"].includes(status)) return "warn";
  return status === "dead" ? "bad" : "idle";
}

const WORDS: Record<string, string> = { exited: "Stopped", partial: "Partly running", dead: "Failed", "not created": "Not created" };
export const dockerWord = (status: string): string => WORDS[status] ?? status.charAt(0).toUpperCase() + status.slice(1);

/** Where a service comes from, in a line. */
export function origin(s: DockerService): string {
  if (s.kind !== "project") return s.image ?? "";
  if (s.source?.type !== "git") return "A compose file";
  const place = (s.source.url ?? "").replace(/^(https:\/\/|git@|ssh:\/\/git@)/, "").replace(/\.git$/, "");
  return s.source.branch ? `${place}, ${s.source.branch}` : place;
}

/** The registry an image is pulled from, when it is not Docker Hub. */
export function registryOf(image: string): string | null {
  const [first = "", rest] = image.split("/");
  return rest !== undefined && (/[.:]/.test(first) || first === "localhost") ? first : null;
}

/** `NAME=value`, a line each. */
export function parseEnv(text: string): { env: Record<string, string>; problem: string | null } {
  const env: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const at = line.indexOf("=");
    const name = at > 0 ? line.slice(0, at).trim() : "";
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) return { env, problem: `"${line.slice(0, 40)}" is not NAME=value` };
    env[name] = line.slice(at + 1);
  }
  return { env, problem: Object.keys(env).length > 40 ? "40 variables at most" : null };
}

/** What the server accepts, so that a mistake is said before it is sent. */
export const RULES = {
  name: { test: (v: string) => /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(v), say: "3 to 32 lowercase letters, digits and dashes" },
  image: {
    test: (v: string) => /^(?!.*(\/\/|\.\.))([a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:\d{1,5})?\/)?[a-z0-9]([a-z0-9._/-]{0,198}[a-z0-9])?(:[A-Za-z0-9_][A-Za-z0-9._-]{0,127})?(@sha256:[a-f0-9]{64})?$/.test(v),
    say: "An image, such as ghcr.io/acme/worker:1.4",
  },
  ports: { test: (v: string) => /^\d{1,5}(,\d{1,5}){0,7}$/.test(v), say: "One port, or several separated by commas" },
  volume: { test: (v: string) => /^\/(?!.*\.\.)[A-Za-z0-9._/-]{1,200}$/.test(v), say: "A folder of the container, such as /data" },
  git: {
    test: (v: string) => /^(?!.*\.\.)(https:\/\/[A-Za-z0-9.-]{1,253}(:\d{1,5})?\/|git@[A-Za-z0-9.-]{1,253}:|ssh:\/\/git@[A-Za-z0-9.-]{1,253}(:\d{1,5})?\/)[A-Za-z0-9._~/-]{1,300}$/.test(v),
    say: "https://… or git@…",
  },
  branch: { test: (v: string) => /^(?![-/])(?!.*\.\.)[A-Za-z0-9._/-]{0,99}[A-Za-z0-9._-]$/.test(v), say: "A branch or a tag" },
  path: { test: (v: string) => /^(?![-/])(?!.*\.\.)[A-Za-z0-9._/-]{1,200}$/.test(v), say: "A path inside the repository" },
  memory: { test: (v: string) => /^[1-9]\d{0,4}[mg]$/.test(v), say: "Such as 512m or 1g" },
  cpus: { test: (v: string) => /^\d{1,2}(\.\d{1,2})?$/.test(v), say: "Such as 0.5 or 2" },
} as const;

export const COMPOSE_EXAMPLE = `services:
  umami:
    image: ghcr.io/umami-software/umami:postgresql-latest
    ports: ["3000"]
    environment:
      DATABASE_URL: postgresql://umami:\${DB_PASSWORD}@db:5432/umami
    depends_on: [db]
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: umami
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes: ["db:/var/lib/postgresql/data"]
volumes:
  db: {}`;
