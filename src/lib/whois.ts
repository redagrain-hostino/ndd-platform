import net from 'node:net';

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
 * 100% Free, Official, Real-time from ANRT
 */
export async function queryMaWhois(domain: string, timeoutMs = 4000): Promise<ParsedWhoisData> {
  const cleanDomain = domain.trim().toLowerCase();
  
  return new Promise((resolve, reject) => {
    let receivedData = '';
    const socket = net.createConnection({ host: 'whois.registre.ma', port: 43 });

    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('Full WHOIS details are temporarily unavailable due to ANRT registry service (whois.registre.ma) being unreachable.'));
    }, timeoutMs);

    socket.on('connect', () => {
      socket.write(`${cleanDomain}\r\n`);
    });

    socket.on('data', (chunk) => {
      receivedData += chunk.toString('utf-8');
    });

    socket.on('end', () => {
      clearTimeout(timer);
      const parsed = parseMaWhoisText(cleanDomain, receivedData);
      resolve(parsed);
    });

    socket.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Full WHOIS details are temporarily unavailable due to ANRT registry service error: ${err.message}`));
    });
  });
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

