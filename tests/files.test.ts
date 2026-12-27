import { describe, expect, it } from 'vitest';
import { csvCell, MAX_UPLOAD_MB, readTextFile } from '../src/files';

describe('files in and out', () => {
  it('refuses a file too large to parse in the browser before reading it', async () => {
    const big = { size: MAX_UPLOAD_MB * 1024 * 1024 + 1, text: () => { throw new Error('read'); } } as unknown as File;
    await expect(readTextFile(big)).rejects.toThrow(`larger than ${MAX_UPLOAD_MB} MB`);
    await expect(readTextFile(new File(['a,b'], 'ok.csv'))).resolves.toBe('a,b');
  });

  it('stops exported text from running as a spreadsheet formula, and leaves numbers alone', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('@cmd')).toBe(`"'@cmd"`);
    expect(csvCell('-12.5')).toBe('"-12.5"');
    expect(csvCell('ISS (ZARYA)')).toBe('"ISS (ZARYA)"');
  });
});
