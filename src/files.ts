export const MAX_UPLOAD_MB = 20;

/** Reads a file the user picked. Uploads are parsed in the browser, so a very large one would freeze the page. */
export async function readTextFile(file: File): Promise<string> {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) throw new Error(`This file is larger than ${MAX_UPLOAD_MB} MB. Split it into smaller files and try again.`);
  try { return await file.text(); } catch { throw new Error('The file could not be read.'); }
}

/** Quotes one CSV cell. Text that a spreadsheet would run as a formula gets a leading apostrophe; numbers are left alone. */
export function csvCell(value: string | number): string {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) && !Number.isFinite(Number(text)) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** A name typed by a person, made safe to use as a file name on any system. */
export const fileName = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[.\s]+/, '').trim().slice(0, 80) || 'mission';
