/** Pages reached from the footer. Each has an address of its own, such as /#privacy, so that it can be linked to. */
export const LEGAL_PAGES = { privacy: 'Privacy Policy', terms: 'Terms of Service' } as const;
export type LegalPage = keyof typeof LEGAL_PAGES;

export const isLegalPage = (id: string): id is LegalPage => id in LEGAL_PAGES;

export function legalPageIn(hash: string): LegalPage | null {
  const id = hash.slice(1);
  return isLegalPage(id) ? id : null;
}
