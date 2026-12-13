import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runHeadlessAgentWorkflow } from '../src/runtime/headless';

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'relic-headless-'));
  const dbPath = join(dir, 'vault.sqlite');
  const blobDir = join(dir, 'blobs');

  try {
    const report = await runHeadlessAgentWorkflow({ dbPath, blobDir });
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) {
      process.exitCode = 1;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

void main();
