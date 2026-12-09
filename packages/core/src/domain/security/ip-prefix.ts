/** The longest textual IPv6 address (an IPv4-mapped one with a full IPv4 tail). */
const MAX_ADDRESS_LENGTH = 45;

const HEXTET = /^[0-9a-fA-F]{1,4}$/;
const IPV4 =
  /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}$/;

/** Strict dotted decimal: four octets 0–255, no leading zeros (they are octal to some parsers). */
function parseIpv4(text: string): [number, number, number, number] | null {
  if (!IPV4.test(text)) return null;
  const [a = 0, b = 0, c = 0, d = 0] = text.split('.').map(Number);
  return [a, b, c, d];
}

function ipv4Prefix(octets: readonly [number, number, number, number]): string {
  return `${octets[0]}.${octets[1]}.${octets[2]}.0/24`;
}

/** The 8 hextets of an IPv6 address, or `null` when the text is not a valid address. */
function parseIpv6(text: string): number[] | null {
  let source = text;

  // An IPv4 tail ("::ffff:10.1.2.3") stands for the last two hextets.
  const lastColon = source.lastIndexOf(':');
  const tail = source.slice(lastColon + 1);
  if (tail.includes('.')) {
    const octets = parseIpv4(tail);
    if (octets === null) return null;
    const high = (octets[0] * 256 + octets[1]).toString(16);
    const low = (octets[2] * 256 + octets[3]).toString(16);
    source = `${source.slice(0, lastColon + 1)}${high}:${low}`;
  }

  // At most one "::" (":::" has two overlapping ones).
  const gap = source.indexOf('::');
  if (gap !== source.lastIndexOf('::')) return null;

  const split = (part: string): string[] => (part === '' ? [] : part.split(':'));
  let groups: string[];
  if (gap === -1) {
    groups = source.split(':');
    if (groups.length !== 8) return null;
  } else {
    const head = split(source.slice(0, gap));
    const rest = split(source.slice(gap + 2));
    const missing = 8 - head.length - rest.length;
    // "::" stands for at least one group of zeros.
    if (missing < 1) return null;
    groups = [...head, ...Array<string>(missing).fill('0'), ...rest];
  }

  if (!groups.every((group) => HEXTET.test(group))) return null;
  return groups.map((group) => Number.parseInt(group, 16));
}

/**
 * The network prefix that the security journal stores instead of a full address
 * (01-CONTEXT §12.9): IPv4 `/24`, IPv6 `/48`.
 *
 * - `192.168.1.77` → `192.168.1.0/24`
 * - `2001:db8:abcd:12::1` → `2001:db8:abcd::/48` (lower-case, no leading zeros)
 * - an IPv4-mapped IPv6 address (`::ffff:10.1.2.3`) follows the IPv4 rule
 * - a list as in `x-forwarded-for` (`"203.0.113.9, 10.0.0.1"`) → its first entry
 * - anything else, including a port, a zone or a bracket → `null`
 *
 * Pure text handling, without `node:net`: the domain layer has no Node built-in.
 */
export function ipPrefix(ip: string | null): string | null {
  if (ip === null) return null;
  const comma = ip.indexOf(',');
  const first = (comma === -1 ? ip : ip.slice(0, comma)).trim();
  if (first === '' || first.length > MAX_ADDRESS_LENGTH) return null;

  const ipv4 = parseIpv4(first);
  if (ipv4 !== null) return ipv4Prefix(ipv4);

  const hextets = parseIpv6(first);
  if (hextets === null) return null;

  const [h0 = 0, h1 = 0, h2 = 0, h3 = 0, h4 = 0, h5 = 0, h6 = 0, h7 = 0] = hextets;
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return ipv4Prefix([h6 >> 8, h6 & 0xff, h7 >> 8, h7 & 0xff]);
  }
  return `${h0.toString(16)}:${h1.toString(16)}:${h2.toString(16)}::/48`;
}
