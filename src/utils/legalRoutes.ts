export type LegalDocumentType = 'privacy' | 'terms';

export const LEGAL_EFFECTIVE_DATE = 'December 14, 2026';

export function getLegalPath(doc: LegalDocumentType): string {
  return doc === 'privacy' ? '/privacy' : '/terms';
}

export function parseLegalRouteFromLocation(
  pathname: string,
  hash = '',
  search = ''
): LegalDocumentType | null {
  const cleanPath = String(pathname || '')
    .trim()
    .toLowerCase()
    .replace(/\/+$/, '');

  if (cleanPath === '/privacy' || cleanPath === '/privacy-policy') {
    return 'privacy';
  }
  if (cleanPath === '/terms' || cleanPath === '/terms-of-service') {
    return 'terms';
  }

  const cleanHash = String(hash || '')
    .trim()
    .toLowerCase()
    .replace(/^#\/?/, '')
    .replace(/\/+$/, '');

  if (cleanHash === 'privacy' || cleanHash === 'privacy-policy') {
    return 'privacy';
  }
  if (cleanHash === 'terms' || cleanHash === 'terms-of-service') {
    return 'terms';
  }

  if (search) {
    try {
      const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
      const val = (params.get('legal') || params.get('page') || '').trim().toLowerCase();
      if (val === 'privacy' || val === 'privacy-policy') return 'privacy';
      if (val === 'terms' || val === 'terms-of-service') return 'terms';
    } catch {
      // Ignore malformed query strings
    }
  }

  return null;
}

export function getLegalDocumentTitle(doc: LegalDocumentType, appName: string): string {
  return doc === 'privacy' ? `Privacy Policy — ${appName}` : `Terms of Service — ${appName}`;
}
