import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { knCapabilities, knRoadmap, knStats } from '../src/data/kn';

const marketingRoot = join(import.meta.dirname, '..');
const read = (...parts: string[]) => readFileSync(join(marketingRoot, ...parts), 'utf8');
const pages = ['index', 'features', 'console', 'architecture', 'roadmap'];

describe('Kelta Next section (/kn/)', () => {
  it.each(pages)('has a %s page on its own layout', (page) => {
    const path = join(marketingRoot, 'src', 'pages', 'kn', `${page}.astro`);
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, 'utf8');
    expect(source).toContain("import KnLayout from '../../layouts/KnLayout.astro'");
    expect(source).not.toContain('BaseLayout');
  });

  it('links every page from its own nav', () => {
    const header = read('src', 'components', 'kn', 'KnHeader.astro');
    for (const page of pages) {
      expect(header).toContain(page === 'index' ? "href: '/kn/'" : `href: '/kn/${page}'`);
    }
  });

  it('leaves the Kelta site header untouched', () => {
    expect(read('src', 'components', 'Header.astro')).not.toContain('/kn');
  });

  it('names a kn-dev source for every capability', () => {
    for (const cap of knCapabilities) {
      expect(cap.source.length).toBeGreaterThan(0);
      expect(cap.items.length).toBeGreaterThan(0);
    }
    for (const stat of knStats) {
      expect(stat.source).toMatch(/\.json$/);
    }
  });

  it('lists every phase from 0 to 8 with an ISO update date', () => {
    expect(knRoadmap.phases.map((p) => p.phase)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Phase ${n}`));
    expect(knRoadmap.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
