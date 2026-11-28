import type { SavedCaseReview } from '../shared/types';

const STORAGE_KEY = 'ledgerly.demo.decisions.v2';
const LEGACY_STORAGE_KEY = 'ledgerly.demo.decisions.v1';
const LAST_OPEN_CASE_KEY = 'ledgerly.demo.lastCaseKey.v1';
const SESSION_ID_KEY = 'ledgerly.demo.sessionId.v1';

let fallbackSessionId: string | null = null;

function createRandomSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sess_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getOrCreateDemoSessionId(): string {
  try {
    const existing = window.sessionStorage.getItem(SESSION_ID_KEY);
    if (existing && existing.length >= 10) {
      return existing;
    }
    const created = createRandomSessionId();
    window.sessionStorage.setItem(SESSION_ID_KEY, created);
    return created;
  } catch {
    if (!fallbackSessionId) {
      fallbackSessionId = createRandomSessionId();
    }
    return fallbackSessionId;
  }
}

export function createReviewId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `REV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  }
  return `REV-${Date.now().toString(36).toUpperCase()}`;
}

export function loadSavedReviews(): SavedCaseReview[] {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item, idx) => ({
      ...item,
      reviewId: item.reviewId || `REV-LEGACY-${idx + 1}`,
      evidenceFingerprint:
        item.evidenceFingerprint ||
        `${item.systemRecommendation?.status || 'UNKNOWN'}::${item.caseKey}`,
      disputedPaise: item.disputedPaise ?? null,
    })) as SavedCaseReview[];
  } catch {
    return [];
  }
}

function persistReviews(reviews: SavedCaseReview[], lastCaseKey?: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(reviews));
    if (lastCaseKey) {
      window.localStorage.setItem(LAST_OPEN_CASE_KEY, lastCaseKey);
    }
  } catch {
    // Ignore storage quota errors in restricted private browsing
  }
}

/**
 * Saves or updates Asha's decision for the active (caseKey + evidenceFingerprint) while
 * strictly preserving any earlier historical entries that were marked Superseded.
 */
export function upsertSavedReview(entry: SavedCaseReview): SavedCaseReview[] {
  const existing = loadSavedReviews();
  const filtered = existing.filter((item) => {
    if (item.superseded) {
      return true; // Always preserve superseded historical audit entries
    }
    const sameCaseAndEvidence =
      item.caseKey === entry.caseKey &&
      item.evidenceFingerprint === entry.evidenceFingerprint;
    return !sameCaseAndEvidence;
  });

  const next = [entry, ...filtered];
  persistReviews(next, entry.caseKey);
  return next;
}

/**
 * When session evidence changes (e.g., removing or restoring GRN-126 on Case 5) and
 * produces a new evidenceFingerprint, marks any non-superseded prior decision for that
 * caseKey as Superseded without deleting the historical entry.
 */
export function markSupersededReviewsForCase(params: {
  caseKey: string;
  newEvidenceFingerprint: string;
  reason: string;
}): SavedCaseReview[] {
  const existing = loadSavedReviews();
  let mutated = false;
  const nowIso = new Date().toISOString();

  const next = existing.map((item) => {
    if (
      item.caseKey === params.caseKey &&
      !item.superseded &&
      item.evidenceFingerprint !== params.newEvidenceFingerprint
    ) {
      mutated = true;
      return {
        ...item,
        superseded: true,
        supersededAt: nowIso,
        supersededReason: params.reason,
      };
    }
    return item;
  });

  if (mutated) {
    persistReviews(next);
  }
  return next;
}

export function loadLastOpenCaseKey(): string | null {
  try {
    return window.localStorage.getItem(LAST_OPEN_CASE_KEY);
  } catch {
    return null;
  }
}

export function saveLastOpenCaseKey(caseKey: string | null): void {
  try {
    if (caseKey) {
      window.localStorage.setItem(LAST_OPEN_CASE_KEY, caseKey);
    } else {
      window.localStorage.removeItem(LAST_OPEN_CASE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearDemoReviews(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    window.localStorage.removeItem(LAST_OPEN_CASE_KEY);
  } catch {
    // Ignore storage errors
  }
}
