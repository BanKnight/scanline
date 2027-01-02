/**
 * Shared tunnel listen/target host rules (feature 29). Pure string helpers
 * used by the extension namespace validators (`kernel/namespaces.ts`), the
 * vault model (`vault/model.ts`) and the tunnel UI/session code so the
 * extension gate, the persisted vault and the wildcard warning agree on the
 * exact host alphabet and the set of all-interface listen addresses.
 */

export const TUNNEL_HOST_PATTERN = /^[A-Za-z0-9._:\[\]-]+$/;
export const MAX_TUNNEL_HOST_CHARS = 253;

/**
 * Canonical string for a listen host: trimmed, lowercased and without a
 * surrounding IPv6 bracket pair.
 */
export function canonicalListenHost(host: string): string {
  const trimmed = host.trim().toLowerCase();
  if (trimmed.startsWith("[") && trimmed.endsWith("]") && trimmed.length > 2) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/** Parses a dotted numeric IPv4 literal (`0`, `0.0`, `0x0`, `127.1`) as a 32-bit address. */
function parseIpv4Number(value: string): number | null {
  let text = value;
  let radix = 10;
  if (/^0x[0-9a-f]*$/i.test(text)) {
    radix = 16;
    text = text.slice(2);
    if (text.length === 0) return 0;
  } else if (text.length > 1 && text.startsWith("0")) {
    if (!/^[0-7]+$/.test(text)) return null;
    radix = 8;
    text = text.slice(1);
  }
  if (radix === 10 && !/^\d+$/.test(text)) return null;
  if (text.length > 32) return null;
  const parsed = parseInt(text, radix);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Expands an IPv4 literal with POSIX inet_aton forms into four octets. */
function ipv4Octets(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length < 1 || parts.length > 4) return null;
  const numbers: number[] = [];
  for (const part of parts) {
    const parsed = parseIpv4Number(part);
    if (parsed === null) return null;
    numbers.push(parsed);
  }
  const last = numbers.pop()!;
  const remaining = 4 - numbers.length;
  const maxLast = 2 ** (8 * remaining);
  if (remaining <= 1) {
    if (last >= 256) return null;
  } else if (last >= maxLast) {
    return null;
  }
  for (const number of numbers) {
    if (number > 255) return null;
  }
  const octets = [...numbers];
  for (let shift = remaining - 1; shift >= 0; shift -= 1) {
    octets.push(Math.floor(last / 2 ** (8 * shift)) % 256);
  }
  return octets;
}

/** Expands an IPv6 literal into eight 16-bit groups; null when malformed. */
function ipv6Groups(host: string): number[] | null {
  if (host.length === 0 || !host.includes(":")) return null;
  const doubleColon = host.indexOf("::");
  if (doubleColon !== host.lastIndexOf("::")) return null;
  const head = doubleColon === -1 ? host : host.slice(0, doubleColon);
  const tail = doubleColon === -1 ? "" : host.slice(doubleColon + 2);
  const parseGroups = (part: string): number[] | null => {
    if (part.length === 0) return [];
    const groups: number[] = [];
    for (const piece of part.split(":")) {
      if (piece.toLowerCase().includes(".")) {
        const octets = ipv4Octets(piece);
        if (octets === null) return null;
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/i.test(piece)) return null;
      groups.push(parseInt(piece, 16));
    }
    return groups;
  };
  const headGroups = parseGroups(head);
  const tailGroups = parseGroups(tail);
  if (headGroups === null || tailGroups === null) return null;
  if (doubleColon === -1) {
    return headGroups.length === 8 ? headGroups : null;
  }
  const total = headGroups.length + tailGroups.length;
  if (total > 7) return null;
  return [
    ...headGroups,
    ...new Array<number>(8 - total).fill(0),
    ...tailGroups,
  ];
}

function allZeroIpv4(value: string): boolean {
  const octets = ipv4Octets(value);
  return octets !== null && octets.every((octet) => octet === 0);
}

function allZeroIpv6(value: string): boolean {
  const groups = ipv6Groups(value);
  if (groups === null) return false;
  if (groups.every((group) => group === 0)) return true;
  // IPv4-mapped all-zero (`::ffff:0.0.0.0`, `::ffff:0`).
  return (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff &&
    groups[6] === 0 &&
    groups[7] === 0
  );
}

/**
 * True when a listen host binds every interface (wildcard warning + second
 * confirming press): any spelling of the IPv4 `0.0.0.0` (including POSIX
 * numeric forms `0`, `0.0`, `0x0`, `00.0.0.0`) or IPv6 `::` (including
 * expanded and IPv4-mapped forms such as `0:0:0:0:0:0:0:0` or
 * `::ffff:0.0.0.0`), plus `*`. Scoped addresses (`::%iface`, `0.0.0.0%eth0`)
 * are rejected by the host alphabet and return false here.
 */
export function isUnspecifiedHost(host: string): boolean {
  const value = canonicalListenHost(host);
  if (value.length === 0) return false;
  if (value === "*") return true;
  if (value.includes(":")) return allZeroIpv6(value);
  return allZeroIpv4(value);
}

/** Canonical wildcard literal allowed in a validated tunnel host field. */
function isCanonicalListenLiteral(host: string): boolean {
  const value = canonicalListenHost(host);
  return value === "0.0.0.0" || value === "::";
}

/**
 * Validates one tunnel bind/target host that passed the character alphabet
 * check. Returns `null` when allowed, `"wildcard"` when it is a non-canonical
 * all-interface spelling (e.g. `0`, `0.0`, `0x0`, `00.0.0.0`,
 * `0:0:0:0:0:0:0:0`, `[::]` without brackets) that glibc/TcpListener would
 * still bind every interface, and `"chars"` when the canonical alphabet rules
 * reject it. Canonical `0.0.0.0`, `::`, `[::]` stay allowed; `*` fails the
 * alphabet (the manual form still warns on it via `isUnspecifiedHost`).
 */
export function tunnelHostProblem(
  input: string,
): "chars" | "wildcard" | null {
  const host = input.trim();
  if (
    host.length === 0 ||
    host.length > MAX_TUNNEL_HOST_CHARS ||
    !TUNNEL_HOST_PATTERN.test(host) ||
    host.startsWith("-")
  ) {
    return "chars";
  }
  if (!isUnspecifiedHost(host)) return null;
  return isCanonicalListenLiteral(host) ? null : "wildcard";
}

/** True when `host` may be persisted or requested as a tunnel host. */
export function validCanonicalTunnelHost(host: string): boolean {
  return tunnelHostProblem(host) === null;
}

/** Plain host alphabet + length + no leading hyphen (targets, generic host fields). */
export function validTunnelHostName(host: string): boolean {
  return (
    host.length > 0 &&
    host.length <= MAX_TUNNEL_HOST_CHARS &&
    TUNNEL_HOST_PATTERN.test(host) &&
    !host.startsWith("-")
  );
}
