import dns from 'node:dns/promises';

export interface MxRecord {
  exchange: string;
  priority: number;
}

export interface SoaRecord {
  nsname: string;
  hostmaster: string;
  serial: number;
  refresh: number;
  retry: number;
  expire: number;
  minttl: number;
}

export interface CaaRecord {
  critical: number;
  issue?: string;
  issuewild?: string;
  iodef?: string;
  contactemail?: string;
  contactphone?: string;
}

export interface DnsLookupResult {
  domain: string;
  responseTimeMs: number;
  records: {
    a: string[];
    aaaa: string[];
    mx: MxRecord[];
    txt: string[];
    ns: string[];
    cname: string[];
    soa: SoaRecord | null;
    caa: CaaRecord[];
  };
  hasRecords: boolean;
}

/**
 * Perform full DNS resolution across multiple record types
 */
export async function lookupDns(domain: string): Promise<DnsLookupResult> {
  const cleanDomain = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const startTime = Date.now();

  const safeResolve = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };

  const [a, aaaa, mx, txtRaw, ns, cname, soa, caa] = await Promise.all([
    safeResolve(() => dns.resolve4(cleanDomain), []),
    safeResolve(() => dns.resolve6(cleanDomain), []),
    safeResolve(() => dns.resolveMx(cleanDomain), []),
    safeResolve(() => dns.resolveTxt(cleanDomain), []),
    safeResolve(() => dns.resolveNs(cleanDomain), []),
    safeResolve(() => dns.resolveCname(cleanDomain), []),
    safeResolve(() => dns.resolveSoa(cleanDomain), null),
    safeResolve(() => dns.resolveCaa(cleanDomain), [])
  ]);

  // Flatten TXT records (node returns string[][])
  const txt = txtRaw.map(chunks => Array.isArray(chunks) ? chunks.join('') : String(chunks));

  const hasRecords = 
    a.length > 0 || 
    aaaa.length > 0 || 
    mx.length > 0 || 
    txt.length > 0 || 
    ns.length > 0 || 
    cname.length > 0 || 
    soa !== null;

  const responseTimeMs = Date.now() - startTime;

  return {
    domain: cleanDomain,
    responseTimeMs,
    records: {
      a,
      aaaa,
      mx,
      txt,
      ns,
      cname,
      soa,
      caa
    },
    hasRecords
  };
}
