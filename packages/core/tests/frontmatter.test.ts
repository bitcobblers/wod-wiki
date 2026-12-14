import { describe, expect, it } from 'vitest';
import { extractFrontmatterTags, extractTypedFrontmatterTags } from '../src';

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
