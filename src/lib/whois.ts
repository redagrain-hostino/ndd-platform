import net from 'node:net';
import { SocksClient } from 'socks';

export interface ParsedWhoisData {
  domainName?: string;
  isAvailable: boolean;
  status?: string[];
  creationDate?: string;
  expiryDate?: string;
  updatedDate?: string;
  registrar?: string;
  registrarAddress?: string;
  registrarEmail?: string;
  registrantName?: string;
  adminName?: string;
  adminEmail?: string;
  adminPhone?: string;
  techName?: string;
  techEmail?: string;
  techPhone?: string;
  nameServers?: string[];
  lastUpdate?: string;
  server: string;
  source: string;
  raw: string;
}

/**
 * Direct Port 43 TCP WHOIS Query to whois.registre.ma
 * Routes through a SOCKS5 proxy when WHOIS_SOCKS5_PROXY is set in .env,
 * so a Moroccan IP can be used for this specific connection even when
 * the machine is on a US/foreign VPN for everything else.
 *
 * WHOIS_SOCKS5_PROXY format:  host:port  (e.g. "proxy.example.ma:1080")
 * Optional auth:              WHOIS_SOCKS5_USER / WHOIS_SOCKS5_PASS
 */
function queryMaWhoisTcp(domain: string, timeoutMs = 4000): Promise<ParsedWhoisData> {
  const proxyEnv = process.env.WHOIS_SOCKS5_PROXY?.trim();

  // ── Proxy path (Moroccan SOCKS5) ──────────────────────────────────────────
  if (proxyEnv) {
    const [proxyHost, proxyPortStr] = proxyEnv.split(':');
    const proxyPort = parseInt(proxyPortStr || '1080', 10);
    const proxyUser = process.env.WHOIS_SOCKS5_USER;
    const proxyPass = process.env.WHOIS_SOCKS5_PASS;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('TCP timeout via SOCKS5 proxy')), timeoutMs);

      SocksClient.createConnection({
        proxy: {
          host: proxyHost,
          port: proxyPort,
          type: 5,
          ...(proxyUser && proxyPass
            ? { userId: proxyUser, password: proxyPass }
            : {})
        },
        command: 'connect',
        destination: { host: 'whois.registre.ma', port: 43 }
      })
        .then(({ socket }) => {
          let receivedData = '';
          socket.write(`${domain}\r\n`);
          socket.on('data', (chunk) => { receivedData += chunk.toString('utf-8'); });
          socket.on('end', () => {
            clearTimeout(timer);
            resolve(parseMaWhoisText(domain, receivedData));
          });
          socket.on('error', (err) => {
            clearTimeout(timer);
            reject(new Error(`SOCKS5 socket error: ${err.message}`));
          });
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(new Error(`SOCKS5 connect failed: ${err.message}`));
        });
    });
  }

  // ── Direct path (bind to local Moroccan interface if set) ────────────────
  // WHOIS_LOCAL_ADDRESS = your machine's real NIC IP (e.g. 192.168.x.x or public MA IP)
  // This forces the socket out through that interface, bypassing the VPN's routing table.
  const localAddress = process.env.WHOIS_LOCAL_ADDRESS?.trim() || undefined;

  return new Promise((resolve, reject) => {
    let receivedData = '';
    const socket = net.createConnection({ host: 'whois.registre.ma', port: 43, localAddress });

    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('TCP timeout: whois.registre.ma port 43 unreachable'));
    }, timeoutMs);

    socket.on('connect', () => { socket.write(`${domain}\r\n`); });
    socket.on('data', (chunk) => { receivedData += chunk.toString('utf-8'); });
    socket.on('end', () => {
      clearTimeout(timer);
      resolve(parseMaWhoisText(domain, receivedData));
    });
    socket.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`TCP error: ${err.message}`));
    });
  });
}

/**
 * HTTP fallback #1 — whoisjson.com free tier (1 000 req/month, no key required for basic)
 * Uses HTTPS port 443 — works even when port 43 is blocked by VPN or firewall.
 */
async function queryMaWhoisHttp(domain: string): Promise<ParsedWhoisData> {
  // whoisjson.com supports plain unauthenticated access on the free tier with limited rate
  const url = `https://whoisjson.com/api/v1/whois?domain=${encodeURIComponent(domain)}`;
  const apiKey = process.env.WHOISJSON_API_KEY; // optional — set to extend quota

  const headers: Record<string, string> = {
    'Accept': 'application/json',
    'User-Agent': 'ndd-platform/1.0'
  };
  if (apiKey) headers['Authorization'] = `TOKEN=${apiKey}`;

  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(8000)
  });

  if (res.status === 429) throw new Error('HTTP fallback rate-limited (whoisjson.com)');
  if (!res.ok) throw new Error(`whoisjson.com responded with HTTP ${res.status}`);

  const data = await res.json();
  if (!data || (!data.domain && !data.name)) throw new Error('Empty response from whoisjson.com');

  // Map whoisjson.com schema → ParsedWhoisData
  const raw = data.raw || JSON.stringify(data, null, 2);
  const isAvailable = data.status === 'available' || (!data.created && !data.registered);

  const nameServers: string[] = Array.isArray(data.nameservers)
    ? data.nameservers.map((ns: any) => (typeof ns === 'string' ? ns : ns.name || ns.host || '').toLowerCase()).filter(Boolean)
    : [];

  const statuses: string[] = Array.isArray(data.status)
    ? data.status
    : typeof data.status === 'string' && data.status
    ? [data.status]
    : [];

  return {
    domainName: data.domain || data.name || domain,
    isAvailable,
    status: statuses.length > 0 ? statuses : undefined,
    creationDate: data.created || data.registered || undefined,
    expiryDate: data.expires || data.expiry || undefined,
    updatedDate: data.changed || data.updated || undefined,
    registrar: data.registrar?.name || (typeof data.registrar === 'string' ? data.registrar : undefined),
    registrantName: data.contacts?.registrant?.organization || data.contacts?.registrant?.name || undefined,
    adminName: data.contacts?.administrative?.name || undefined,
    adminEmail: data.contacts?.administrative?.email || undefined,
    adminPhone: data.contacts?.administrative?.phone || undefined,
    techName: data.contacts?.technical?.name || undefined,
    techEmail: data.contacts?.technical?.email || undefined,
    techPhone: data.contacts?.technical?.phone || undefined,
    nameServers: nameServers.length > 0 ? nameServers : undefined,
    server: 'whoisjson.com (HTTP fallback)',
    source: 'whoisjson.com HTTPS API (port-43 fallback)',
    raw
  };
}

/**
 * HTTP fallback #2 — rdap.org aggregator (HTTPS, fully free, no key)
 * Last resort when both TCP port 43 and whoisjson.com are unavailable.
 */
async function queryMaWhoisRdap(domain: string): Promise<ParsedWhoisData> {
  const url = `https://rdap.org/domain/${encodeURIComponent(domain)}`;
  const res = await fetch(url, {
    headers: { 'Accept': 'application/rdap+json, application/json' },
    signal: AbortSignal.timeout(8000)
  });

  if (res.status === 404) {
    return {
      domainName: domain,
      isAvailable: true,
      server: 'rdap.org (HTTP fallback)',
      source: 'rdap.org HTTPS (port-43 fallback)',
      raw: `Domain ${domain} not found on RDAP (404).`
    };
  }
  if (!res.ok) throw new Error(`rdap.org responded with HTTP ${res.status}`);

  const data = await res.json();

  let creationDate: string | undefined;
  let expiryDate: string | undefined;
  let updatedDate: string | undefined;
  if (Array.isArray(data.events)) {
    for (const ev of data.events) {
      if (ev.eventAction === 'registration') creationDate = ev.eventDate;
      if (ev.eventAction === 'expiration') expiryDate = ev.eventDate;
      if (ev.eventAction === 'last changed') updatedDate = ev.eventDate;
    }
  }

  const nameServers: string[] = Array.isArray(data.nameservers)
    ? data.nameservers.map((ns: any) => (ns.ldhName || '').toLowerCase()).filter(Boolean)
    : [];

  let registrar: string | undefined;
  let registrantName: string | undefined;
  let adminName: string | undefined;
  let adminEmail: string | undefined;

  if (Array.isArray(data.entities)) {
    for (const entity of data.entities) {
      const fn = entity.vcardArray?.[1]?.find((f: any) => f[0] === 'fn')?.[3];
      const email = entity.vcardArray?.[1]?.find((f: any) => f[0] === 'email')?.[3];
      if (entity.roles?.includes('registrar')) registrar = fn || entity.handle;
      if (entity.roles?.includes('registrant')) registrantName = fn || entity.handle;
      if (entity.roles?.includes('administrative')) { adminName = fn; adminEmail = email; }
    }
  }

  return {
    domainName: data.ldhName || domain,
    isAvailable: false,
    status: Array.isArray(data.status) ? data.status : undefined,
    creationDate,
    expiryDate,
    updatedDate,
    registrar,
    registrantName,
    adminName,
    adminEmail,
    nameServers: nameServers.length > 0 ? nameServers : undefined,
    server: 'rdap.org (HTTP fallback)',
    source: 'rdap.org HTTPS (port-43 fallback)',
    raw: JSON.stringify(data, null, 2)
  };
}

/**
 * .ma WHOIS with multi-tier fallback:
 *   1. TCP port 43 → whois.registre.ma (official, real-time)
 *   2. whoisjson.com HTTPS API (free, works through any VPN)
 *   3. rdap.org HTTPS aggregator (last resort)
 */
export async function queryMaWhois(domain: string, timeoutMs = 4000): Promise<ParsedWhoisData> {
  const cleanDomain = domain.trim().toLowerCase();

  // 1. Try TCP port 43 first (fastest, most complete data)
  try {
    return await queryMaWhoisTcp(cleanDomain, timeoutMs);
  } catch (tcpErr: any) {
    console.warn(`[whois] TCP port 43 failed for ${cleanDomain}: ${tcpErr.message} — trying HTTP fallbacks`);
  }

  // 2. HTTP fallback via whoisjson.com (HTTPS, no port-43 dependency)
  try {
    return await queryMaWhoisHttp(cleanDomain);
  } catch (httpErr: any) {
    console.warn(`[whois] whoisjson.com fallback failed for ${cleanDomain}: ${httpErr.message} — trying rdap.org`);
  }

  // 3. Last resort: rdap.org aggregator
  try {
    return await queryMaWhoisRdap(cleanDomain);
  } catch (rdapErr: any) {
    throw new Error(
      `WHOIS unavailable for ${cleanDomain}: all sources failed (TCP port 43 blocked, whoisjson.com unreachable, rdap.org unreachable). ` +
      `Check your network connection or VPN settings.`
    );
  }
}

function parseMaWhoisText(domain: string, raw: string): ParsedWhoisData {
  const isAvailable = raw.includes('The queried object does not exist') || raw.includes('No Object Found');

  const getMatch = (regex: RegExp) => {
    const match = raw.match(regex);
    return match ? match[1].trim() : undefined;
  };

  const getAllMatches = (regex: RegExp): string[] => {
    const results: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = regex.exec(raw)) !== null) {
      if (match[1] && !results.includes(match[1].trim())) {
        results.push(match[1].trim());
      }
    }
    return results;
  };

  const nameServers = getAllMatches(/Name Server:\s*([^\r\n]+)/gi);
  const statuses = getAllMatches(/Domain Status:\s*([^\r\n]+)/gi);

  return {
    domainName: getMatch(/Domain Name:\s*([^\r\n]+)/i) || domain,
    isAvailable,
    status: statuses.length > 0 ? statuses : undefined,
    creationDate: getMatch(/Creation Date:\s*([^\r\n]+)/i),
    expiryDate: getMatch(/Registry Expiry Date:\s*([^\r\n]+)/i) || getMatch(/Registrar Registration Expiration Date:\s*([^\r\n]+)/i),
    updatedDate: getMatch(/Updated Date:\s*([^\r\n]+)/i),
    registrar: getMatch(/Registrar:\s*([^\r\n]+)/i),
    registrarAddress: getMatch(/Registrar Street Address:\s*([^\r\n]+)/i),
    registrarEmail: getMatch(/Registrar Email:\s*([^\r\n]+)/i),
    registrantName: getMatch(/Registrant Name:\s*([^\r\n]+)/i),
    adminName: getMatch(/Admin Name:\s*([^\r\n]+)/i),
    adminEmail: getMatch(/Admin Email:\s*([^\r\n]+)/i),
    adminPhone: getMatch(/Admin Phone:\s*([^\r\n]+)/i),
    techName: getMatch(/Tech Name:\s*([^\r\n]+)/i),
    techEmail: getMatch(/Tech Email:\s*([^\r\n]+)/i),
    techPhone: getMatch(/Tech Phone:\s*([^\r\n]+)/i),
    nameServers: nameServers.length > 0 ? nameServers : undefined,
    lastUpdate: getMatch(/Last update of WHOIS database:\s*([^\r\n<]+)/i),
    server: 'Official ANRT Registry',
    source: 'Official ANRT Registry',
    raw
  };
}

/**
 * Free RDAP Query for international/generic domains (.com, .org, .net, etc.)
 */
export async function queryRdapWhois(domain: string): Promise<ParsedWhoisData> {
  const cleanDomain = domain.trim().toLowerCase();
  const url = `https://rdap.org/domain/${cleanDomain}`;

  try {
    const res = await fetch(url, {
      headers: { 'Accept': 'application/rdap+json, application/json' },
      signal: AbortSignal.timeout(6000)
    });

    if (res.status === 404) {
      return {
        domainName: cleanDomain,
        isAvailable: true,
        server: 'rdap.org',
        source: 'ICANN RDAP Open Protocol',
        raw: `Domain ${cleanDomain} was not found on RDAP (Status: 404 Not Found). The domain may be available for registration.`
      };
    }

    if (!res.ok) {
      throw new Error(`RDAP query responded with HTTP ${res.status}`);
    }

    const data = await res.json();
    
    // Extract dates
    let creationDate: string | undefined;
    let expiryDate: string | undefined;
    let updatedDate: string | undefined;

    if (Array.isArray(data.events)) {
      for (const ev of data.events) {
        if (ev.eventAction === 'registration') creationDate = ev.eventDate;
        if (ev.eventAction === 'expiration') expiryDate = ev.eventDate;
        if (ev.eventAction === 'last changed') updatedDate = ev.eventDate;
      }
    }

    // Extract nameservers
    const nameServers: string[] = [];
    if (Array.isArray(data.nameservers)) {
      for (const ns of data.nameservers) {
        if (ns.ldhName) nameServers.push(ns.ldhName.toLowerCase());
      }
    }

    // Extract registrar & entities
    let registrar: string | undefined;
    let registrantName: string | undefined;

    if (Array.isArray(data.entities)) {
      for (const entity of data.entities) {
        if (entity.roles?.includes('registrar')) {
          registrar = entity.vcardArray?.[1]?.find((f: any) => f[0] === 'fn')?.[3] || entity.handle;
        }
        if (entity.roles?.includes('registrant')) {
          registrantName = entity.vcardArray?.[1]?.find((f: any) => f[0] === 'fn')?.[3] || entity.handle;
        }
      }
    }

    return {
      domainName: data.ldhName || cleanDomain,
      isAvailable: false,
      status: Array.isArray(data.status) ? data.status : undefined,
      creationDate,
      expiryDate,
      updatedDate,
      registrar,
      registrantName,
      nameServers: nameServers.length > 0 ? nameServers : undefined,
      server: 'rdap.org',
      source: 'ICANN RDAP Open Protocol (Free REST API)',
      raw: JSON.stringify(data, null, 2)
    };
  } catch (err: any) {
    throw new Error(`Failed to query RDAP: ${err.message}`);
  }
}

/**
 * Universal WHOIS dispatcher
 */
export async function lookupWhois(domain: string): Promise<ParsedWhoisData> {
  const clean = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const isMa = clean.endsWith('.ma');

  if (isMa) {
    return await queryMaWhois(clean);
  } else {
    return await queryRdapWhois(clean);
  }
}

export interface AnrtComplianceStatus {
  isBlocked: boolean;
  dnsStatus: number; // 3 = NXDOMAIN, 0 = NOERROR
  isNxDomain: boolean;
  hasServerHold: boolean;
  reason?: string;
}

/**
 * Check if a .ma domain has been blocked by ANRT via Google DNS API
 * When documents (CIN / RC) are not submitted/validated, ANRT drops DNS delegation (NXDOMAIN / Status 3)
 */
export async function checkAnrtCompliance(domain: string, whoisStatuses?: string[]): Promise<AnrtComplianceStatus> {
  const clean = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const hasServerHold = Array.isArray(whoisStatuses) && whoisStatuses.some(s => s.toLowerCase().includes('serverhold'));

  try {
    const res = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(clean)}&type=NS`, {
      headers: { 'Accept': 'application/dns-json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(6000)
    });

    if (!res.ok) {
      return {
        isBlocked: false,
        dnsStatus: -1,
        isNxDomain: false,
        hasServerHold,
        reason: undefined
      };
    }

    const data = await res.json();
    // In DNS protocol & Google DNS API, Status 3 is NXDOMAIN (Non-Existent Domain)
    const isNxDomain = data.Status === 3;
    const isBlocked = isNxDomain;

    return {
      isBlocked,
      dnsStatus: typeof data.Status === 'number' ? data.Status : -1,
      isNxDomain,
      hasServerHold,
      reason: isNxDomain 
        ? 'Domain blocked by ANRT (Google DNS returned Status 3)'
        : undefined
    };
  } catch (err: any) {
    return {
      isBlocked: false,
      dnsStatus: -1,
      isNxDomain: false,
      hasServerHold,
      reason: undefined
    };
  }
}

