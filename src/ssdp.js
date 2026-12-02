// -----------------------------------------------------------------------------
// SSDP answers (UPnP Device Architecture 1.1, section 1).
//
// The container sits on a Docker bridge: SSDP multicast never reaches it. The
// core, on the host network, sends the M-SEARCH for us (manifest
// `network_discovery`, search target `upnp:rootdevice`) and relays the raw
// answers: `[{ source_ip, source_port, headers }]`, `headers` being the raw
// text of the answer. Everything here is untrusted input.
// -----------------------------------------------------------------------------

// Every UPnP root device answers this target, once per root device: one
// answer = one physical device, whatever its type.
export const SEARCH_TARGET = 'upnp:rootdevice';

/**
 * Parse the raw text of an SSDP message into lowercased headers, plus its
 * kind: `response` (answer to an M-SEARCH) or `notify` (announcement).
 * Returns null for anything else (an M-SEARCH of another host, garbage).
 */
export function parseSsdpMessage(raw) {
  const lines = String(raw ?? '')
    .slice(0, 8192)
    .split(/\r?\n/);
  let kind;
  if (/^HTTP\/1\.[01]\s+200/i.test(lines[0] ?? '')) {
    kind = 'response';
  } else if (/^NOTIFY\s+\*\s+HTTP\/1\.[01]/i.test(lines[0] ?? '')) {
    kind = 'notify';
  } else {
    return null;
  }
  const headers = {};
  for (const line of lines.slice(1)) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      const name = line.slice(0, colon).trim().toLowerCase();
      if (!(name in headers)) {
        headers[name] = line.slice(colon + 1).trim();
      }
    }
  }
  return { kind, headers };
}

/** `max-age` of a CACHE-CONTROL header, in seconds, or null. */
export function parseMaxAge(cacheControl) {
  const match = /max-age\s*=\s*"?(\d{1,7})/i.exec(String(cacheControl ?? ''));
  if (!match) {
    return null;
  }
  const value = Number(match[1]);
  return value > 0 ? value : null;
}

/**
 * The stable identifier of a device: the UUID of its USN (`uuid:<id>::…`),
 * lowercased, reduced to the characters an external id may hold (a colon
 * separates the features). It survives IP changes, reboots and updates.
 */
export function platformIdOfUsn(usn) {
  const match = /^\s*uuid:([^:\s]+)/i.exec(String(usn ?? ''));
  if (!match) {
    return null;
  }
  const id = match[1]
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_')
    .slice(0, 100);
  return /[a-z0-9]/.test(id) ? id : null;
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** True for a dotted IPv4 address. */
export function isIpv4(value) {
  return typeof value === 'string' && IPV4.test(value);
}

/**
 * The description URL of an answer, only when it points to the device that
 * answered (an http URL on the source address): an SSDP answer is forged
 * easily, and the integration must not fetch whatever URL the LAN hands it.
 */
export function descriptionUrlOf(location, sourceIp) {
  try {
    const url = new URL(String(location ?? ''));
    if (url.protocol !== 'http:' || url.username || url.password) {
      return null;
    }
    return url.hostname === sourceIp ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Turn the raw results of a scan into one sighting per root device:
 * `Map<platformId, { id, ip, location, maxAge, server, alive }>`. Answers to
 * another search target, from an IPv6 or non-IPv4 source, or without a usable
 * USN are ignored. A `ssdp:byebye` announcement (never relayed by a 5.x core,
 * handled for completeness) gives `alive: false`.
 */
export function sightingsOf(results) {
  const sightings = new Map();
  for (const result of Array.isArray(results) ? results : []) {
    if (!isIpv4(result?.source_ip)) {
      continue;
    }
    const message = parseSsdpMessage(result.headers);
    if (!message) {
      continue;
    }
    const { headers } = message;
    const target = message.kind === 'notify' ? headers.nt : headers.st;
    if (String(target ?? '').toLowerCase() !== SEARCH_TARGET) {
      continue;
    }
    const id = platformIdOfUsn(headers.usn);
    if (!id) {
      continue;
    }
    const alive =
      message.kind === 'response' || String(headers.nts ?? '').toLowerCase() !== 'ssdp:byebye';
    // Two answers with the same UUID (a spoofing host, a device on two
    // interfaces): the first one of the search wins, the address stays stable.
    if (sightings.has(id)) {
      continue;
    }
    sightings.set(id, {
      id,
      ip: result.source_ip,
      location: descriptionUrlOf(headers.location, result.source_ip),
      maxAge: parseMaxAge(headers['cache-control']),
      server: String(headers.server ?? '')
        // eslint-disable-next-line no-control-regex -- strip control characters
        .replace(/[\u0000-\u001f]/g, '')
        .slice(0, 100),
      alive,
    });
  }
  return sightings;
}
