export interface BucketKey {
  id?: string;
  name: string;
  scope: string;
}
export interface Bucket {
  name: string;
  objects: number;
  bytes: number;
  unfinished_uploads?: number;
  quota?: { bytes: number | null; objects: number | null };
  public: boolean;
  domain?: string | null;
  keys?: BucketKey[];
  apps?: string[];
  lifecycle?: { expire_days?: number | null; expire_prefix?: string | null; abort_days?: number | null };
  cors?: string[];
}
export interface Storage {
  installed: boolean;
  running?: boolean;
  health?: string | null;
  version?: string;
  s3_endpoint?: string;
  region?: string;
  endpoint?: string | null;
  data?: string;
  since?: string | null;
  buckets?: Bucket[];
  totals?: { buckets: number; objects: number; bytes: number };
}
export interface AccessKey {
  id: string;
  name: string;
  buckets?: { name: string; scope: string }[];
}

export type Scope = "read" | "write" | "read-write" | "full";
export const SCOPES: readonly { value: Scope; label: string }[] = [
  { value: "read", label: "Read" },
  { value: "write", label: "Write" },
  { value: "read-write", label: "Read and write" },
  { value: "full", label: "Everything, its settings too" },
];
export const scopeLabel = (scope: string): string => SCOPES.find((s) => s.value === scope)?.label ?? scope;

export const isBucketName = (v: string): boolean => /^[a-z0-9]([a-z0-9-]|\.(?!\.)){1,61}[a-z0-9]$/.test(v);
export const isKeyName = (v: string): boolean => /^[a-z0-9][a-z0-9._-]{0,62}$/.test(v);
export const isSize = (v: string): boolean => /^[1-9]\d{0,6}[MGT]$/.test(v);

const UNITS: readonly [string, number][] = [
  ["T", 1024 ** 4],
  ["G", 1024 ** 3],
  ["M", 1024 ** 2],
];
/** A number of bytes as the server takes a quota: `50G`. */
export function quotaOf(bytes: number | null | undefined): string {
  if (!bytes) return "";
  const unit = UNITS.find(([, n]) => bytes % n === 0) ?? (["M", 1024 ** 2] as const);
  return `${Math.max(1, Math.round(bytes / unit[1]))}${unit[0]}`;
}

/** The key Cipi made for an app carries its name. */
const APP = "app-";
export const appOf = (key: BucketKey): string | null => (key.name.startsWith(APP) ? key.name.slice(APP.length) : null);

export const originProblem = (v: string): string | null => (/^(\*|https?:\/\/[A-Za-z0-9.*-]{1,253}(:\d{1,5})?)$/.test(v) ? null : `${v} is not a site: write it as https://app.example.com`);

/** The lines a Laravel app needs for its s3 disk. */
export function storageEnv(s: Storage, bucket = "<bucket>", key = "<key>", secret = "<secret>"): string {
  return [
    "FILESYSTEM_DISK=s3",
    `AWS_ENDPOINT=${s.endpoint ? `https://${s.endpoint}` : `http://${s.s3_endpoint ?? "127.0.0.1:3900"}`}`,
    `AWS_DEFAULT_REGION=${s.region ?? "garage"}`,
    "AWS_USE_PATH_STYLE_ENDPOINT=true",
    `AWS_BUCKET=${bucket}`,
    `AWS_ACCESS_KEY_ID=${key}`,
    `AWS_SECRET_ACCESS_KEY=${secret}`,
  ].join("\n");
}
