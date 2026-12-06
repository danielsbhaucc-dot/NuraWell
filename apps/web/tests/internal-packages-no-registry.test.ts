import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Weekly security review 2026-12-06: dependency-confusion wave on npm (coinme-* / @coinme-security/*
// at 99.0.0, OSSF malicious-packages #1890) beacons from postinstall when a build resolves an internal
// name from the public registry. Our internal packages live in npm workspaces. The @platform scope on
// npm belongs to a third party (it already hosts @platform/auth), so a public @platform/hooks@99.0.0
// could appear at any time. Every internal package must stay a workspace link, never a registry tarball,
// and must stay private so it can never be published by mistake.
const ROOT = join(__dirname, '../../..');
const INTERNAL_SCOPES = ['@platform/', '@core/', '@saas/', '@weight-loss/'];

type LockEntry = { link?: boolean; resolved?: string; version?: string; name?: string };

function workspacePackageJsons(): string[] {
  const out: string[] = [];
  for (const base of ['apps', 'packages', 'packages/@platform', 'packages/@core']) {
    const dir = join(ROOT, base);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const pj = join(dir, name, 'package.json');
      if (existsSync(pj)) out.push(pj);
    }
  }
  return out;
}

describe('internal packages never resolve from the public npm registry', () => {
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')) as { packages: Record<string, LockEntry> };
  const workspaces = workspacePackageJsons().map((p) => JSON.parse(readFileSync(p, 'utf8')) as { name?: string; private?: boolean });
  const internalNames = new Set(workspaces.map((w) => w.name).filter((n): n is string => Boolean(n)));

  it('finds the internal workspace packages', () => {
    expect(internalNames.has('@platform/hooks')).toBe(true);
    expect(internalNames.has('@platform/auth')).toBe(true);
    expect(internalNames.has('@core/security-privacy')).toBe(true);
  });

  it('every lockfile entry for an internal name or scope is a workspace link, not a registry download', () => {
    const bad: string[] = [];
    for (const [path, entry] of Object.entries(lock.packages)) {
      const idx = path.lastIndexOf('node_modules/');
      if (idx === -1) continue;
      const name = path.slice(idx + 'node_modules/'.length);
      const internal = internalNames.has(name) || INTERNAL_SCOPES.some((s) => name.startsWith(s));
      if (!internal) continue;
      if (!entry.link || (entry.resolved && /^https?:/i.test(entry.resolved))) bad.push(`${path} -> ${entry.resolved ?? 'no link'}`);
    }
    expect(bad).toEqual([]);
  });

  it('every workspace package is private (cannot be published to npm)', () => {
    const notPrivate = workspaces.filter((w) => w.private !== true).map((w) => w.name);
    expect(notPrivate).toEqual([]);
  });
});
