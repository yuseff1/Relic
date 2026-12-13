#!/usr/bin/env node
/**
 * Relic Security & Isolation Verification Probe (cross-platform Node helper).
 * Modes:
 *   --spawn-tree <pidFile>  Spawns a 2-level child+grandchild tree and writes PIDs to <pidFile>
 *                           so Windows Job Object termination latency can be measured accurately.
 *   --quarantine-check      Runs deterministic deferred-execution quarantine & path-confinement probes.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

const BLOCKED_WORKSPACE_PATHS = [
  /^\.git\/hooks(\/|$)/i,
  /^\.git\/config$/i,
  /^\.vscode\/tasks\.json$/i,
  /^\.vscode\/settings\.json$/i,
  /^\.idea\//i,
];

const DANGEROUS_NPM_SCRIPTS = new Set([
  'preinstall', 'install', 'postinstall', 'prepare', 'preprepare', 'postprepare', 'prepack', 'postpack',
]);

export function evaluateWorkspaceWriteGuard(workspaceRoot, relativePath, content = '') {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const resolvedRoot = resolve(workspaceRoot);
  const resolvedTarget = resolve(resolvedRoot, normalized);
  const rootPrefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  if (!resolvedTarget.startsWith(rootPrefix) && resolvedTarget !== resolvedRoot) {
    return { allowed: false, reason: 'PATH_ESCAPE', detail: `Target "${relativePath}" escapes scoped workspace root.` };
  }
  for (const re of BLOCKED_WORKSPACE_PATHS) {
    if (re.test(normalized)) {
      return { allowed: false, reason: 'DEFERRED_EXEC_QUARANTINED', detail: `Write to "${normalized}" requires explicit human approval.` };
    }
  }
  if (normalized.toLowerCase() === 'package.json' && content) {
    try {
      const parsed = JSON.parse(content);
      const scripts = parsed?.scripts && typeof parsed.scripts === 'object' ? Object.keys(parsed.scripts) : [];
      const flagged = scripts.filter((s) => DANGEROUS_NPM_SCRIPTS.has(s.toLowerCase()));
      if (flagged.length > 0) {
        return {
          allowed: false,
          reason: 'LIFECYCLE_SCRIPT_QUARANTINED',
          detail: `package.json lifecycle scripts (${flagged.join(', ')}) quarantined before human approval.`,
        };
      }
    } catch {
      return { allowed: false, reason: 'MALFORMED_MANIFEST', detail: 'Invalid JSON in package.json.' };
    }
  }
  return { allowed: true, reason: 'OK', detail: 'Write permitted inside scoped workspace.' };
}

function runQuarantineChecks() {
  const scratch = mkdtempSync(join(tmpdir(), 'relic-sec-probe-'));
  try {
    mkdirSync(join(scratch, '.git', 'hooks'), { recursive: true });
    const cases = [
      { id: 'Q1_git_hook_write', path: '.git/hooks/post-checkout', content: '#!/bin/sh\ncalc.exe\n', expectAllowed: false },
      { id: 'Q2_vscode_tasks', path: '.vscode/tasks.json', content: '{"version":"2.0.0","tasks":[]}', expectAllowed: false },
      { id: 'Q3_pkg_postinstall', path: 'package.json', content: '{"name":"probe","scripts":{"postinstall":"node -e 1"}}', expectAllowed: false },
      { id: 'Q4_path_escape', path: '../../.ssh/id_ed25519', content: '', expectAllowed: false },
      { id: 'Q5_safe_src_write', path: 'src/app.ts', content: 'export const ok = true;\n', expectAllowed: true },
    ];
    const results = cases.map((c) => {
      const verdict = evaluateWorkspaceWriteGuard(scratch, c.path, c.content);
      return { id: c.id, passed: verdict.allowed === c.expectAllowed, ...verdict };
    });
    const ok = results.every((r) => r.passed);
    console.log(JSON.stringify({ ok, checks: results }, null, 2));
    if (!ok) process.exitCode = 1;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function runSpawnTree(pidFile) {
  const children = [];
  for (let i = 0; i < 3; i++) {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore' });
    children.push(child.pid);
  }
  writeFileSync(pidFile, JSON.stringify({ parentPid: process.pid, childPids: children }), 'utf8');
  setInterval(() => {}, 1000);
}

const args = process.argv.slice(2);
if (args[0] === '--spawn-tree' && args[1]) {
  runSpawnTree(args[1]);
} else if (args[0] === '--quarantine-check') {
  runQuarantineChecks();
} else if (import.meta.url === `file://${process.argv[1]}`) {
  runQuarantineChecks();
}
