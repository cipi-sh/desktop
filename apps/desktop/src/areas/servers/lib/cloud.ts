export interface AwsApp {
  app: string;
  mail?: string | null;
  mail_attached?: boolean;
  bucket?: string | null;
  storage_attached?: boolean;
  database?: string | null;
  database_attached?: boolean;
  cache?: string | null;
  cache_attached?: boolean;
  queues?: string[] | string | null;
  queues_attached?: boolean;
}
export interface AwsInstance {
  id: string;
  kind?: string;
  engine?: string;
  version?: string;
  class?: string;
  shared?: boolean;
  app?: string;
  status?: string;
  apps?: string[];
}
export interface Aws {
  installed?: boolean;
  ec2?: boolean;
  account?: string;
  region?: string;
  role?: string;
  installed_at?: number | null;
  /** Only root reaches the role of the instance. */
  guard?: boolean;
  boundary_policy?: string;
  suggested_role?: string;
  apps?: AwsApp[];
  /** Only a Cipi that can use RDS, ElastiCache and SQS says it. */
  instances?: AwsInstance[];
  network?: { vpc?: string; cidrs?: string[]; sg?: string } | null;
}
export interface Serverless {
  setup?: boolean;
  nat?: "instance" | "gateway";
  subnet?: string;
  cidr?: string;
  private_ip?: string;
  bucket?: string;
  proxy?: boolean;
  ports?: (number | string)[];
  setup_at?: number | null;
  apps?: { app: string; mode?: string; version?: string; routes?: string[]; live?: boolean }[];
}

export interface Use {
  what: string;
  where: string;
  /** Kept on AWS, but the app does not use it now. */
  off: boolean;
}
/** What an app has on AWS, one line for each service. */
export function usesOf(a: AwsApp): Use[] {
  const queues = Array.isArray(a.queues) ? a.queues.join(", ") : (a.queues ?? "");
  const all: [string, string | null | undefined, boolean | undefined][] = [
    ["Mail", a.mail, a.mail_attached],
    ["Files", a.bucket, a.storage_attached],
    ["Database", a.database, a.database_attached],
    ["Cache", a.cache, a.cache_attached],
    ["Queues", queues, a.queues_attached],
  ];
  return all.flatMap(([what, where, on]) => (where ? [{ what, where, off: on === false }] : []));
}

const ENGINES: Record<string, string> = { mariadb: "MariaDB", mysql: "MySQL", postgres: "PostgreSQL", valkey: "Valkey", redis: "Redis" };
export const instanceKind = (i: AwsInstance): string => [i.kind === "cache" ? "ElastiCache" : "RDS", `${ENGINES[i.engine ?? ""] ?? i.engine ?? ""} ${i.version ?? ""}`.trim(), i.class].filter(Boolean).join(", ");

export interface PolicyDoc {
  name: string;
  what: string;
  json: string;
}
type RawPolicies = Record<string, unknown>;
/** The documents to paste in the console of AWS, in the order the steps name them. */
export function policiesOf(p: RawPolicies, aws: Aws): PolicyDoc[] {
  const doc = (name: unknown, fallback: string, what: string, body: unknown): PolicyDoc[] => (body ? [{ name: typeof name === "string" ? name : fallback, what, json: JSON.stringify(body, null, 2) }] : []);
  return [
    ...doc(p.boundary_name, aws.boundary_policy ?? "cipi-app-boundary", "The most any app of this server can ever do. Cipi cannot change it.", p.boundary_policy),
    ...doc(p.role_name, aws.suggested_role ?? "cipi-server", "For the role of the instance: users of its own only, and only within the first document.", p.server_policy),
    ...doc(p.server_lambda_policy_name, "cipi-server-lambda", "Optional, on the same role: for apps on Lambda.", p.server_lambda_policy),
    ...doc(p.server_data_policy_name, "cipi-server-data", "Optional, on the same role: for databases on RDS, caches on ElastiCache and jobs on SQS.", p.server_data_policy),
  ];
}

const PORTS: Record<string, string> = { 3306: "MariaDB or MySQL", 5432: "PostgreSQL", 6379: "Valkey or Redis", 11211: "Memcached", 25: "mail", 465: "mail", 587: "mail", 2525: "mail" };
export const portName = (port: number | string): string => (PORTS[String(port)] ? `${port} (${PORTS[String(port)]})` : String(port));
