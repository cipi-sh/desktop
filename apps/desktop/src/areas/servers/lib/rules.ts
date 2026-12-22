/** What the server accepts in a few kinds of fields: the reason why not, or null. */
const DOMAIN = /^(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export const isDomain = (v: string): boolean => DOMAIN.test(v) && v.length <= 253;
export function isAddress(v: string): boolean {
  const four = V4.exec(v);
  if (four) return four.slice(1).every((part) => Number(part) <= 255);
  return /^[0-9a-f:]*:[0-9a-f:.]*$/i.test(v) && (v.match(/:/g)?.length ?? 0) >= 2 && !/:::/.test(v);
}
/** An address, or a network such as `10.0.0.0/8`. */
export function isNetwork(v: string): boolean {
  const [address = "", bits, more] = v.split("/");
  if (more !== undefined || !isAddress(address)) return false;
  return bits === undefined || (/^\d{1,3}$/.test(bits) && Number(bits) <= (address.includes(":") ? 128 : 32));
}
export const isPort = (v: string | number): boolean => /^\d+$/.test(String(v)) && Number(v) >= 1 && Number(v) <= 65535;

export const domainProblem = (v: string): string | null => (isDomain(v) ? null : `${v} is not a domain`);
export const networkProblem = (v: string): string | null => (isNetwork(v) ? null : `${v} is not an address or a network`);
/** `host` or `host:port`. */
export function backendProblem(v: string): string | null {
  const [host = "", port, more] = v.split(":");
  if (more !== undefined || (port !== undefined && !isPort(port))) return `${v} is not a host, or a host:port`;
  return isAddress(host) || /^[a-z0-9]([a-z0-9.-]{0,98}[a-z0-9])?$/i.test(host) ? null : `${v} is not a host, or a host:port`;
}
