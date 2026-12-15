import { describe, expect, it } from 'vitest';
import {
  extractFrontmatterBlock,
  extractFrontmatterTags,
  extractTypedFrontmatterTags,
  hasOpeningFrontmatterDelimiter,
  parseFrontmatter,
  patchFrontmatterProperty,
} from '../src';

describe('extractFrontmatterBlock & delimiter envelope (WW-270)', () => {
  it('accepts UTF-8 BOM, leading blank lines, horizontal whitespace around ---, and mixed/CRLF/CR endings', () => {
    const crlfDoc = '\uFEFF  \t \r\n\r\n  ---  \r\nslug: sled-drive\r\nlabel: Sled Drive\r\n\t---\t \r\n\r\nBody prose.';
    const block = extractFrontmatterBlock(crlfDoc);
    expect(block).not.toBeNull();
    expect(block!.yaml).toBe('slug: sled-drive\nlabel: Sled Drive');
    expect(block!.rawYaml).toBe('slug: sled-drive\r\nlabel: Sled Drive');
    expect(block!.body).toBe('\r\nBody prose.');
    expect(block!.eol).toBe('\r\n');
    expect(crlfDoc.slice(block!.from, block!.to)).toBe('  ---  \r\nslug: sled-drive\r\nlabel: Sled Drive\r\n\t---\t ');
    expect(crlfDoc.slice(block!.bodyFrom)).toBe('\r\nBody prose.');
    expect(hasOpeningFrontmatterDelimiter(crlfDoc)).toBe(true);

    const crDoc = '---\rslug: cr-effort\rlabel: CR Effort\r---\rCR body';
    const crBlock = extractFrontmatterBlock(crDoc);
    expect(crBlock).not.toBeNull();
    expect(crBlock!.yaml).toBe('slug: cr-effort\nlabel: CR Effort');
    expect(crBlock!.body).toBe('CR body');
    expect(crBlock!.eol).toBe('\r');

    const eofDoc = '---\nslug: eof-effort\n---';
    const eofBlock = extractFrontmatterBlock(eofDoc);
    expect(eofBlock).not.toBeNull();
    expect(eofBlock!.yaml).toBe('slug: eof-effort');
    expect(eofBlock!.body).toBe('');
    expect(eofBlock!.to).toBe(eofDoc.length);
    expect(eofBlock!.bodyFrom).toBe(eofDoc.length);
  });

  it('accepts empty frontmatter blocks (---\\n---)', () => {
    const emptyEof = '---\n---';
    const b1 = extractFrontmatterBlock(emptyEof);
    expect(b1).not.toBeNull();
    expect(b1!.yaml).toBe('');
    expect(b1!.rawYaml).toBe('');
    expect(b1!.body).toBe('');

    const emptyWithBody = '---\r\n---\r\n# Title';
    const b2 = extractFrontmatterBlock(emptyWithBody);
    expect(b2).not.toBeNull();
    expect(b2!.yaml).toBe('');
    expect(b2!.body).toBe('# Title');
    expect(b2!.eol).toBe('\r\n');
  });

  it('rejects missing, unclosed, mid-body, or malformed delimiter lines', () => {
    expect(extractFrontmatterBlock('# Heading\n\nBody only')).toBeNull();
    expect(hasOpeningFrontmatterDelimiter('# Heading\n\nBody only')).toBe(false);

    expect(extractFrontmatterBlock('# Heading\n---\nslug: mid\n---')).toBeNull();
    expect(hasOpeningFrontmatterDelimiter('# Heading\n---\nslug: mid\n---')).toBe(false);

    expect(extractFrontmatterBlock('```time\n---\nslug: fenced\n---\n```')).toBeNull();
    expect(hasOpeningFrontmatterDelimiter('```time\n---\nslug: fenced\n---\n```')).toBe(false);

    const unclosed = '\uFEFF\n  ---  \nslug: unclosed\nlabel: Missing Close';
    expect(extractFrontmatterBlock(unclosed)).toBeNull();
    expect(hasOpeningFrontmatterDelimiter(unclosed)).toBe(true);

    for (const bad of [
      '---foo\nslug: a\n---',
      '----\nslug: a\n----',
      '--\nslug: a\n--',
      '--- slug: a\n---',
      '---\nslug: a\n---bar',
    ]) {
      expect(extractFrontmatterBlock(bad)).toBeNull();
    }
  });

  it('parseFrontmatter and patchFrontmatterProperty honor BOM, leading blank lines, spaced ---, CRLF/CR, and empty blocks', () => {
    const raw = '\uFEFF\r\n  ---  \r\nslug: sled\r\nlabel: Sled\r\n  ---\r\nBody line';
    const parsed = parseFrontmatter(raw);
    expect(parsed.meta).toEqual({ slug: 'sled', label: 'Sled' });
    expect(parsed.body).toBe('Body line');

    const patched = patchFrontmatterProperty(raw, ['label'], 'Sled Drive');
    expect(patched.startsWith('\uFEFF\r\n---')).toBe(true);
    expect(patched).toContain('label: Sled Drive\r\n');
    expect(patched.endsWith('\r\nBody line')).toBe(true);
    expect(parseFrontmatter(patched).meta).toEqual({ slug: 'sled', label: 'Sled Drive' });

    const patchedEmpty = patchFrontmatterProperty('---\n---\nBody', ['slug'], 'fresh');
    expect(patchedEmpty).toBe('---\nslug: fresh\n---\nBody');
  });
});

describe('frontmatter tag extraction (WW-253)', () => {
  it('extractTypedFrontmatterTags preserves category type when category is a known tag type', () => {
    const doc = [
      '---',
      'category: [metcon, benchmark]',
      'domain: conditioning',
      'tags: [hero, outdoor]',
      '---',
      '# Murph',
    ].join('\n');

    const typed = extractTypedFrontmatterTags(doc, ['category', 'domain', 'tags']);

    expect(typed).toContainEqual({ label: 'metcon', type: 'category' });
    expect(typed).toContainEqual({ label: 'benchmark', type: 'category' });
    expect(typed).toContainEqual({ label: 'conditioning', type: 'domain' });
    expect(typed).toContainEqual({ label: 'hero' });
    expect(typed).toContainEqual({ label: 'outdoor' });
  });

  it('extractFrontmatterTags preserves tags preference and category fallback', () => {
    const withTags = [
      '---',
      'category: strength',
      'tags: [barbell]',
      '---',
      '# Heavy Day',
    ].join('\n');
    const categoryOnly = [
      '---',
      'category: strength',
      '---',
      '# Heavy Day',
    ].join('\n');

    expect(extractFrontmatterTags(withTags)).toEqual(['barbell']);
    expect(extractFrontmatterTags(categoryOnly)).toEqual(['strength']);
  });
});
