/**
 * Central State Synchronizer for NDD Verification Progress,
 * Document Verifications, Late Documents Transmission Queue, and Tickets.
 */

export interface DomainComplianceState {
  status: 'Valid' | 'Under Review' | 'Invalid' | 'No documents';
  sentToSRS: 'Must be sent' | 'Pending' | 'Sent';
  sentToANRT: 'Must be sent' | 'Pending' | 'Sent';
  sentAlertEmail: string;
  alertCount: number;
  firstAlertSent: boolean;
  secondAlertSent: boolean;
  lastUpdated: string;
}

const STORAGE_KEY = 'ndd_platform_sync_store_v1';

export function normalizeDomain(domain: string): string {
  if (!domain) return '';
  return domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
}

/**
 * Retrieve all saved domain states from localStorage
 */
export function getAllDomainSyncStates(): Record<string, DomainComplianceState> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch (err) {
    console.error('Failed to parse domain sync state from localStorage:', err);
    return {};
  }
}

/**
 * Retrieve a specific domain's sync state
 */
export function getDomainSyncState(domain: string): DomainComplianceState | null {
  const norm = normalizeDomain(domain);
  if (!norm) return null;
  const all = getAllDomainSyncStates();
  return all[norm] || null;
}

/**
 * Save or update a domain's state in localStorage and notify listeners
 */
export function saveDomainSyncState(
  domain: string, 
  partial: Partial<DomainComplianceState>
): DomainComplianceState | null {
  const norm = normalizeDomain(domain);
  if (!norm || typeof window === 'undefined') return null;

  const all = getAllDomainSyncStates();
  const existing: DomainComplianceState = all[norm] || {
    status: 'Under Review',
    sentToSRS: 'Pending',
    sentToANRT: 'Pending',
    sentAlertEmail: '—',
    alertCount: 0,
    firstAlertSent: false,
    secondAlertSent: false,
    lastUpdated: new Date().toISOString()
  };

  const updated: DomainComplianceState = {
    ...existing,
    ...partial,
    lastUpdated: new Date().toISOString()
  };

  all[norm] = updated;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    window.dispatchEvent(
      new CustomEvent('ndd-state-synced', {
        detail: { domain: norm, state: updated }
      })
    );
  } catch (err) {
    console.error('Failed to save domain sync state to localStorage:', err);
  }

  return updated;
}

/**
 * Mark a domain as Valid (approved KYC documents).
 * When Valid:
 * - Status becomes 'Valid'
 * - SRS becomes 'Must be sent' (unless already 'Sent')
 * - ANRT becomes 'Must be sent' (unless already 'Sent')
 * - Alert Email becomes '—' / 'Done'
 */
export function markDomainValid(
  domain: string, 
  options?: { srsSent?: boolean; anrtSent?: boolean }
): DomainComplianceState | null {
  const existing = getDomainSyncState(domain);
  const currentSRS = options?.srsSent 
    ? 'Sent' 
    : (existing?.sentToSRS === 'Sent' ? 'Sent' : 'Must be sent');
  const currentANRT = options?.anrtSent 
    ? 'Sent' 
    : (existing?.sentToANRT === 'Sent' ? 'Sent' : 'Must be sent');

  return saveDomainSyncState(domain, {
    status: 'Valid',
    sentToSRS: currentSRS,
    sentToANRT: currentANRT
  });
}

/**
 * Mark a domain as Invalid (rejected KYC documents).
 */
export function markDomainInvalid(domain: string): DomainComplianceState | null {
  const existing = getDomainSyncState(domain);
  const srs = existing?.sentToSRS === 'Sent' ? 'Sent' : 'Pending';
  const anrt = existing?.sentToANRT === 'Sent' ? 'Sent' : 'Pending';

  return saveDomainSyncState(domain, {
    status: 'Invalid',
    sentToSRS: srs,
    sentToANRT: anrt
  });
}

/**
 * Mark a domain as Under Review.
 */
export function markDomainUnderReview(domain: string): DomainComplianceState | null {
  const existing = getDomainSyncState(domain);
  const srs = existing?.sentToSRS === 'Sent' ? 'Sent' : 'Pending';
  const anrt = existing?.sentToANRT === 'Sent' ? 'Sent' : 'Pending';

  return saveDomainSyncState(domain, {
    status: 'Under Review',
    sentToSRS: srs,
    sentToANRT: anrt
  });
}

/**
 * Update SRS or ANRT transmission status for a domain
 */
export function setDomainTransmission(
  domain: string, 
  target: 'SRS' | 'ANRT', 
  isSent: boolean
): DomainComplianceState | null {
  const existing = getDomainSyncState(domain);
  const isCurrentlyValid = existing?.status === 'Valid';
  const fallback = isCurrentlyValid ? 'Must be sent' : 'Pending';
  const newTransmissionStatus = isSent ? 'Sent' : fallback;

  if (target === 'SRS') {
    return saveDomainSyncState(domain, {
      sentToSRS: newTransmissionStatus
    });
  } else {
    return saveDomainSyncState(domain, {
      sentToANRT: newTransmissionStatus
    });
  }
}

/**
 * Record that an alert email or resolution ticket was dispatched for this domain
 */
export function markDomainAlertSent(domain: string): DomainComplianceState | null {
  const existing = getDomainSyncState(domain);
  const currentCount = existing?.alertCount || 0;
  const newCount = currentCount + 1;
  const isNoDocs = existing?.status === 'No documents';

  const emailText = isNoDocs 
    ? (newCount >= 2 ? '2 Alerts Sent' : '1st Sent') 
    : 'Sent';

  return saveDomainSyncState(domain, {
    alertCount: newCount,
    firstAlertSent: true,
    secondAlertSent: newCount >= 2,
    sentAlertEmail: emailText
  });
}
