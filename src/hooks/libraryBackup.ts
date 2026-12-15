import { invoke } from '@tauri-apps/api/core';
import { desktop } from '../desktop';
import { openRelicDb, relicStorage } from '../core/storage';
import { restoreEmptyLibrary } from '../core/validateBackup';

// Keep IPC memory bounded even for multi-gigabyte videos. Rust owns the destination.
export async function transfer(blob: Blob, backup: boolean): Promise<string> {
  const id = crypto.randomUUID();
  await invoke('begin', { id, size: blob.size, backup });
  try {
    const chunk = 2 * 1024 * 1024;
    for (let offset = 0; offset < blob.size; offset += chunk) {
      const bytes = await blob.slice(offset, offset + chunk).arrayBuffer();
      await invoke('append', bytes, { headers: { 'x-relic-id': id } });
    }
    return await invoke<string>('finish', { id });
  } catch (error) {
    await invoke('cancel', { id });
    throw error;
  }
}

export async function downloadLibraryBackup(): Promise<string> {
  const { blob, referenceCount } = await relicStorage.exportLibraryBlob();
  if (desktop) {
    await transfer(blob, true);
    return `Exported ${referenceCount} library references to Downloads`;
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), {
    href: url,
    download: `relic-library-${new Date().toISOString().slice(0, 10)}.ndjson`,
  });
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return `Exported ${referenceCount} library references`;
}


export async function importLibraryBackup(file: File) {
  async function restoreDesktop() {
    const db = await openRelicDb();
    try { return await restoreEmptyLibrary(db, file); }
    finally { db.close(); }
  }
  const summary = await (desktop ? restoreDesktop() : relicStorage.importLibraryStream(file));
  return { summary, wsList: await relicStorage.listWorkspaces() };
}
