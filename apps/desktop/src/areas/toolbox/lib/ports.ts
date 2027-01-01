/** What usually answers on a port. */
export const USUAL: Record<number, string> = { 22: "SSH", 25: "SMTP", 53: "DNS", 80: "HTTP", 443: "HTTPS", 465: "SMTPS", 587: "SMTP", 993: "IMAPS", 1025: "Mail catcher", 3000: "Node", 3306: "MySQL or MariaDB", 5173: "Vite", 5432: "PostgreSQL", 6379: "Redis or Valkey", 7700: "Meilisearch", 8000: "artisan serve", 8080: "HTTP", 8443: "HTTPS", 9000: "PHP-FPM or MinIO", 9200: "Elasticsearch", 11211: "Memcached", 27017: "MongoDB" };

/** The ones a server is most often asked about. */
export const ASKED = [22, 80, 443, 3306, 5432, 6379] as const;

/** Those that speak TLS from the first byte, so there is a certificate to see. */
export const WITH_TLS: readonly number[] = [443, 465, 993, 8443];

/** Those that do not speak HTTP. */
export const NOT_HTTP: readonly number[] = [22, 25, 53, 465, 587, 993, 1025, 3306, 5432, 6379, 11211, 27017];

export const isPort = (port: number): boolean => Number.isInteger(port) && port >= 1 && port <= 65535;

/** This computer, by any of its names. */
export const isHere = (host: string): boolean => /^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|::1|\[::1\])$/i.test(host);
