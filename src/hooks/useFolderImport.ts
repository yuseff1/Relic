import { useRef, useState } from 'react';
import { openRelicDb } from '../core/storage';
import type { DirectoryEntry } from '../core/importDirectory';
import type { LibrarySession } from './useLibrarySession';

export function useFolderImport(session: LibrarySession, camera: React.RefObject<{ x: number; y: number }>, close: (open: boolean) => void) {
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(entries: Iterable<DirectoryEntry> | FileSystemDirectoryHandle) {
    if (pending.current || session.activeWorkspace.isDemo) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    close(false);
    const workspaceId = session.activeWorkspace.id;
    const parentId = session.activeFolderId;
    const { signal } = controller;
    const cancel = () => controller.abort();
    const progress = (n: number) => session.showToast(n ? `Importing folder · ${n} files` : 'Reading folder…',
      { persist: true, actionLabel: 'Cancel', onAction: cancel });
    progress(0);
    let db: IDBDatabase | undefined;
    let saved = false;
    try {
      await session.flushPendingEdits();
      db = await openRelicDb();
      const { importDirectory, readDirectory } = await import('../core/importDirectory');
      const source = 'kind' in entries ? readDirectory(entries, signal) : entries;
      const result = await importDirectory(db, source, {
        workspaceId, parentId, signal, anchor: camera.current ?? session.activeWorkspace.camera,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        progress: count => { if (count % 10 === 0) progress(count); },
      });
      saved = true;
      if (workspaceId === session.activeWorkspaceRef.current.id && parentId === session.activeFolderIdRef.current) {
        await session.enterFolder(result.folder.id);
      }
      session.showToast(`Imported “${result.folder.name}” · ${result.files} ${result.files === 1 ? 'file' : 'files'}`);
    } catch (error) {
      if (saved) session.showToast('Folder saved. Reopen the workspace to see it.', { tone: 'error' });
      else if (signal.aborted) session.showToast('Folder import canceled.');
      else session.showToast(error instanceof DOMException && error.name === 'QuotaExceededError'
        ? 'Not enough local storage. Free up space and try again.'
        : 'Could not import the folder. Check file access and local storage, then try again.', { tone: 'error' });
    } finally {
      db?.close();
      pending.current = null;
      setBusy(false);
    }
  }

  async function choose() {
    if (pending.current) return;
    const picker = window as Window & { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> };
    if (!picker.showDirectoryPicker) return input.current?.click();
    try {
      const dir = await picker.showDirectoryPicker();
      await run(dir);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      input.current?.click();
    }
  }

  function fromInput(files: FileList | null) {
    if (files?.length) void run(Array.from(files, file => ({ path: file.webkitRelativePath, file })));
    if (input.current) input.current.value = '';
  }
  return { input, choose, fromInput, busy };
}
