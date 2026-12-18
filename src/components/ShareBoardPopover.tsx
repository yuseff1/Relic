import { useState } from 'react';
import { Button, Glass } from './RelicPrimitives';
import { CheckIcon, CloseIcon, CopyIcon, ExternalLinkIcon } from '../icons/RelicIcons';
import type { SharedBoardSnapshot } from '../core/boardShare';

interface ShareBoardPopoverProps {
  defaultTitle: string;
  itemCount: number;
  cadCount: number;
  connectionCount: number;
  onPublish: (title: string) => Promise<{ ok: true; slug: string; url: string; snapshot: SharedBoardSnapshot } | { ok: false; error: string }>;
  onPreviewShared: (snapshot: SharedBoardSnapshot) => void;
  onClose: () => void;
}

export function ShareBoardPopover({
  defaultTitle,
  itemCount,
  cadCount,
  connectionCount,
  onPublish,
  onPreviewShared,
  onClose,
}: ShareBoardPopoverProps) {
  const [title, setTitle] = useState(defaultTitle);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const [published, setPublished] = useState<{ slug: string; url: string; snapshot: SharedBoardSnapshot } | null>(null);
  const [copied, setCopied] = useState(false);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishing) return;
    setPublishing(true);
    setError('');
    try {
      const res = await onPublish(title.trim() || defaultTitle);
      if (!res.ok) {
        setError(res.error);
      } else {
        setPublished({ slug: res.slug, url: res.url, snapshot: res.snapshot });
      }
    } finally {
      setPublishing(false);
    }
  };

  const handleCopy = async () => {
    if (!published) return;
    try {
      await navigator.clipboard.writeText(published.url);
    } catch {
      // ignore headless clipboard limits
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Glass variant="regular" className="relic-glass-card p-4 text-[var(--relic-text-primary)]">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-[13.5px] font-semibold" style={{ color: 'var(--relic-text-primary)' }}>
            Share interactive board
          </h2>
          <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--relic-text-secondary)' }}>
            Orbitable 3D CAD, live windows &amp; linked lines
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close share popover"
          className="relic-btn flex h-7 w-7 items-center justify-center rounded-full"
          style={{ color: 'var(--relic-text-secondary)' }}
        >
          <CloseIcon size={15} />
        </button>
      </div>

      <div
        className="tabular mt-3 flex items-center gap-2 rounded-[8px] px-2.5 py-1.5 font-mono text-[11px]"
        style={{
          backgroundColor: 'var(--relic-control)',
          border: '1px solid var(--relic-hairline)',
          color: 'var(--relic-text-secondary)',
        }}
      >
        <span>{itemCount} items</span>
        {cadCount > 0 && (
          <>
            <span style={{ opacity: 0.45 }}>·</span>
            <span>{cadCount} 3D CAD</span>
          </>
        )}
        {connectionCount > 0 && (
          <>
            <span style={{ opacity: 0.45 }}>·</span>
            <span>{connectionCount} lines</span>
          </>
        )}
      </div>

      <form onSubmit={handlePublish} className="mt-3 flex flex-col gap-2">
        <label htmlFor="share-board-title" className="sr-only">
          Shared board title
        </label>
        <input
          id="share-board-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Board title"
          maxLength={80}
          data-testid="share-title-input"
          className="relic-field h-[34px] px-2.5 text-[16px] sm:text-[13px] outline-none"
        />

        {error && (
          <p role="alert" className="text-[12px]" style={{ color: 'var(--relic-error)' }}>
            {error}
          </p>
        )}

        <Button
          type="submit"
          variant="filled"
          disabled={publishing || itemCount === 0}
          data-testid="share-publish-btn"
          className="relic-card-cta !h-[34px] w-full justify-center !text-[12.5px]"
        >
          {publishing ? 'Publishing…' : published ? 'Update published link' : 'Publish interactive link'}
        </Button>
      </form>

      {published && (
        <div
          className="mt-3 rounded-[10px] p-2.5"
          style={{
            backgroundColor: 'var(--relic-control)',
            border: '1px solid var(--relic-hairline-strong)',
          }}
        >
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              readOnly
              value={published.url}
              data-testid="share-url-output"
              aria-label="Published share link"
              className="min-w-0 flex-1 bg-transparent font-mono text-[11px] outline-none"
              style={{ color: 'var(--relic-text-primary)' }}
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              type="button"
              onClick={handleCopy}
              data-testid="share-copy-btn"
              className="relic-btn flex h-7 shrink-0 items-center gap-1 rounded-[7px] px-2 text-[11px] font-medium"
              style={{
                border: '1px solid var(--relic-hairline-strong)',
                color: 'var(--relic-text-primary)',
              }}
            >
              {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <button
            type="button"
            data-testid="share-preview-btn"
            onClick={() => {
              onPreviewShared(published.snapshot);
              onClose();
            }}
            className="relic-btn mt-2 flex h-[30px] w-full items-center justify-center gap-1.5 rounded-[8px] text-[12px] font-medium"
            style={{
              border: '1px solid var(--relic-hairline-strong)',
              color: 'var(--relic-text-primary)',
            }}
          >
            <ExternalLinkIcon size={13} />
            <span>Open interactive shared view</span>
          </button>
        </div>
      )}
    </Glass>
  );
}

export default ShareBoardPopover;
