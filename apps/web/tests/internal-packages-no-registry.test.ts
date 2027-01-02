import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Weekly security review 2026-12-06: dependency-confusion wave on npm (coinme-* / @coinme-security/*
// at 99.0.0, OSSF malicious-packages #1890) beacons from postinstall when a build resolves an internal
// name from the public registry. Our internal packages live in npm workspaces. The @platform scope on
// npm belongs to a third party (it already hosts @platform/auth), so a public @platform/hooks@99.0.0
// could appear at any time. Every internal package must stay a workspace link, never a registry tarball,
// and must stay private so it can never be published by mistake.
describe('internal packages never resolve from the public npm registry', () => {
  const root = join(__dirname, '../../..');
  const internalScopes = ['@platform/', '@core/', '@saas/', '@weight-loss/'];

  const packageJsonsIn = (base: string): string[] => {
    const dir = join(root, base);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .map((name) => join(dir, name, 'package.json'))
      .filter((p) => existsSync(p));
  };

  const workspaces = ['apps', 'packages', 'packages/@platform', 'packages/@core']
    .flatMap(packageJsonsIn)
    .map((p) => JSON.parse(readFileSync(p, 'utf8')) as { name?: string; private?: boolean });
  const internalNames = new Set(workspaces.map((w) => w.name ?? '').filter(Boolean));

  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as {
    packages: Record<string, { link?: boolean; resolved?: string }>;
  };

  const packageName = (lockPath: string): string => lockPath.slice(lockPath.lastIndexOf('node_modules/') + 'node_modules/'.length);
  const isInternal = (name: string): boolean => internalNames.has(name) || internalScopes.some((s) => name.startsWith(s));
  const fromRegistry = (entry: { link?: boolean; resolved?: string }): boolean =>
    entry.link !== true || /^https?:/i.test(entry.resolved ?? '');

  it('finds the internal workspace packages', () => {
    expect(internalNames.has('@platform/hooks')).toBe(true);
    expect(internalNames.has('@platform/auth')).toBe(true);
    expect(internalNames.has('@core/security-privacy')).toBe(true);
  });

  it('every lockfile entry for an internal name or scope is a workspace link, not a registry download', () => {
    const bad = Object.entries(lock.packages)
      .filter(([p]) => p.includes('node_modules/'))
      .filter(([p]) => isInternal(packageName(p)))
      .filter(([, entry]) => fromRegistry(entry))
      .map(([p, entry]) => `${p} -> ${entry.resolved ?? 'not a link'}`);
    expect(bad).toEqual([]);
  });

  it('flags a registry tarball for an internal name', () => {
    expect(fromRegistry({ resolved: 'https://registry.npmjs.org/@platform/hooks/-/hooks-99.0.0.tgz' })).toBe(true);
    expect(fromRegistry({ link: true, resolved: 'packages/@platform/hooks' })).toBe(false);
    expect(isInternal('@platform/hooks')).toBe(true);
    expect(isInternal('react')).toBe(false);
  });

  it('every workspace package is private (cannot be published to npm)', () => {
    expect(workspaces.filter((w) => w.private !== true).map((w) => w.name)).toEqual([]);
  });
});
