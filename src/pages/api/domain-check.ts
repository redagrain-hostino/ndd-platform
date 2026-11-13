import type { APIRoute } from 'astro';
import { lookupWhois, checkAnrtCompliance } from '../../lib/whois';
import { lookupDns } from '../../lib/dns';

export const prerender = false;

export const ALL: APIRoute = async ({ request, url }) => {
  let domain = url.searchParams.get('domain');

  if (!domain && request.method === 'POST') {
    try {
      const body = await request.json();
      domain = body.domain;
    } catch {
      // ignore json parse error
    }
  }

  if (!domain || typeof domain !== 'string') {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Missing or invalid "domain" parameter. Example: ?domain=hostino.ma'
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }

  // Normalize domain
  const cleanDomain = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .split('/')[0]
    .split('?')[0]
    .split('#')[0];

  if (!cleanDomain || !cleanDomain.includes('.')) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Please provide a valid fully qualified domain name (e.g. example.ma or example.com).'
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }

  const isMaDomain = cleanDomain.endsWith('.ma');

  try {
    const [whoisResult, dnsResult] = await Promise.allSettled([
      lookupWhois(cleanDomain),
      lookupDns(cleanDomain)
    ]);

    const whois = whoisResult.status === 'fulfilled' 
      ? { data: whoisResult.value, error: null } 
      : { data: null, error: whoisResult.reason?.message || 'WHOIS lookup failed: all sources (TCP port 43, whoisjson.com, rdap.org) are unreachable.' };

    const dns = dnsResult.status === 'fulfilled' 
      ? { data: dnsResult.value, error: null } 
      : { data: null, error: dnsResult.reason?.message || 'DNS query failed' };

    // Check ANRT compliance via Google DNS (NXDOMAIN detection for missing documents)
    let anrtCompliance = null;
    if (isMaDomain && whois.data && !whois.data.isAvailable) {
      anrtCompliance = await checkAnrtCompliance(cleanDomain, whois.data.status);
    } else if (isMaDomain && !whois.data && dns.data?.resolved) {
      // If WHOIS is down, we can still check ANRT delegation compliance via DNS
      anrtCompliance = await checkAnrtCompliance(cleanDomain);
    }

    // Comprehensive Status Evaluation (Active vs ServerHold vs Blocked)
    const whoisStatuses: string[] = whois.data?.status || [];
    const hasServerHold = whoisStatuses.some(s => s.toLowerCase().includes('serverhold'));
    const isAnrtBlocked = anrtCompliance?.isBlocked ?? false;
    const isAvailable = whois.data?.isAvailable ?? false;
    const isWhoisDown = !whois.data && Boolean(whois.error);
    const hasDnsRecords = (dns.data?.records?.a?.length ?? 0) > 0 || (dns.data?.records?.ns?.length ?? 0) > 0;

    let computedStatus: 'active' | 'server_hold' | 'anrt_blocked' | 'available' | 'client_hold' | 'inactive' | 'unknown' = 'active';
    let statusLabel = 'Active';
    let statusBadgeColor = 'emerald';
    let statusDescription = 'Domain is actively registered and operational in DNS.';

    if (isAvailable) {
      computedStatus = 'available';
      statusLabel = 'Available';
      statusBadgeColor = 'slate';
      statusDescription = 'This domain is not currently registered.';
    } else if (isAnrtBlocked) {
      computedStatus = 'anrt_blocked';
      statusLabel = 'Blocked by ANRT (NXDOMAIN)';
      statusBadgeColor = 'red';
      statusDescription = 'Moroccan registry (ANRT) suspended DNS delegation (RCODE 3 : NXDOMAIN) due to unvalidated identification documents.';
    } else if (hasServerHold) {
      computedStatus = 'server_hold';
      statusLabel = 'Server Hold';
      statusBadgeColor = 'amber';
      statusDescription = 'The registry has placed this domain on "serverHold". DNS delegation is deactivated by the registry.';
    } else if (whoisStatuses.some(s => s.toLowerCase().includes('clienthold'))) {
      computedStatus = 'client_hold';
      statusLabel = 'Client Hold';
      statusBadgeColor = 'amber';
      statusDescription = 'The registrar has placed this domain on "clientHold". DNS resolution is suspended by registrar.';
    } else if (isWhoisDown && !hasDnsRecords) {
      computedStatus = 'unknown';
      statusLabel = 'Status Unknown (WHOIS Down)';
      statusBadgeColor = 'amber';
      statusDescription = 'Could not retrieve registration info because ANRT WHOIS is down and DNS has no active records.';
    } else if (isWhoisDown && hasDnsRecords) {
      computedStatus = 'active';
      statusLabel = 'Active (via DNS)';
      statusBadgeColor = 'emerald';
      statusDescription = 'Domain is active and resolves in DNS, but registry contact details are temporarily unavailable.';
    }

    const statusInfo = {
      status: computedStatus,
      label: statusLabel,
      badgeColor: statusBadgeColor,
      description: statusDescription,
      hasServerHold,
      isAnrtBlocked,
      isWhoisDown,
      isActive: computedStatus === 'active',
      rawStatuses: whoisStatuses
    };

    return new Response(
      JSON.stringify({
        success: true,
        domain: cleanDomain,
        isMaDomain,
        anrtCompliance,
        statusInfo,
        timestamp: new Date().toISOString(),
        whois,
        dns
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store, no-cache, must-revalidate'
        }
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err.message || 'Internal server error while resolving domain'
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }
};
