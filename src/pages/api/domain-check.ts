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
      : { data: null, error: whoisResult.reason?.message || 'WHOIS query failed' };

    const dns = dnsResult.status === 'fulfilled' 
      ? { data: dnsResult.value, error: null } 
      : { data: null, error: dnsResult.reason?.message || 'DNS query failed' };

    // Check ANRT compliance via Google DNS (NXDOMAIN detection for missing documents)
    let anrtCompliance = null;
    if (isMaDomain && whois.data && !whois.data.isAvailable) {
      anrtCompliance = await checkAnrtCompliance(cleanDomain, whois.data.status);
    }

    return new Response(
      JSON.stringify({
        success: true,
        domain: cleanDomain,
        isMaDomain,
        anrtCompliance,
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
