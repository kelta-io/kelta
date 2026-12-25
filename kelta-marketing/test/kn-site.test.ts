import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { knCapabilities, knRoadmap, knStats, knProject } from '../src/data/kn';

const marketingRoot = join(import.meta.dirname, '..');
const read = (...parts: string[]) => readFileSync(join(marketingRoot, ...parts), 'utf8');
const pages = ['index', 'features', 'console', 'architecture', 'roadmap', 'project'];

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

  it('derives current metadata from a committed revision', () => {
    expect(knProject.commit).toMatch(/^[a-f0-9]{40}$/);
    expect(knStats[0].value).toBe(String(knProject.catalogs.find(c => c.name === 'field-types')?.count));
    expect(knProject.documents.length).toBeGreaterThan(100);
    expect(knProject.features.length).toBeGreaterThan(100);
    expect(knProject.api.length).toBeGreaterThan(100);
    expect(knProject.cli.length).toBeGreaterThan(20);
  });

  it('distinguishes closed phases with passing gates from closure decisions', () => {
    expect(knRoadmap.phases[1].statusLabel).toBe('Closed · passing gate');
    expect(knRoadmap.phases[2].statusLabel).toBe('Closed · passing gate');
    expect(knRoadmap.phases[3].statusLabel).toBe('Closed by decision');
    expect(knRoadmap.phases[4].statusLabel).toBe('Closed by decision');
    for (const phase of knProject.phases) {
      expect(knRoadmap.phases[phase.number].status === 'done').toBe(Boolean(phase.closure));
    }
  });

  it('lists every phase from 0 to 10 with an ISO update date', () => {
    expect(knRoadmap.phases.map((p) => p.phase)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `Phase ${n}`));
    expect(knRoadmap.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
