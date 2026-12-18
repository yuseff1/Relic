import { Button, Glass } from './RelicPrimitives';
import { CloseIcon } from '../icons/RelicIcons';
import type { SharedBoardSnapshot } from '../core/boardShare';

interface SharedBoardBannerProps {
  board: SharedBoardSnapshot;
  remixing: boolean;
  onRemix: () => void;
  onExit: () => void;
}

export function SharedBoardBanner({ board, remixing, onRemix, onExit }: SharedBoardBannerProps) {
  return (
    <div
      data-testid="shared-board-banner"
      className="fixed left-1/2 z-40 -translate-x-1/2"
      style={{ top: 'calc(var(--edge-inset) + env(safe-area-inset-top, 0px))' }}
    >
      <Glass
        variant="regular"
        className="relic-glass-card flex items-center gap-2.5 !rounded-full px-3 py-1.5 text-[var(--relic-text-primary)]"
      >
        <span
          className="rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.05em]"
          style={{
            backgroundColor: 'var(--relic-control)',
            border: '1px solid var(--relic-hairline-strong)',
            color: 'var(--relic-text-secondary)',
          }}
        >
          Shared board
        </span>
        <span className="max-w-[200px] truncate text-[12.5px] font-medium sm:max-w-[280px]">
          {board.title}
        </span>
        <Button
          type="button"
          variant="filled"
          disabled={remixing}
          data-testid="shared-remix-btn"
          onClick={onRemix}
          className="relic-card-cta !h-[28px] !rounded-full !px-3 !text-[12px]"
        >
          {remixing ? 'Remixing…' : 'Remix into my canvas'}
        </Button>
        <button
          type="button"
          data-testid="shared-exit-btn"
          onClick={onExit}
          aria-label="Exit shared board view"
          title="Return to my workspace"
          className="relic-btn flex h-7 w-7 items-center justify-center rounded-full"
          style={{ color: 'var(--relic-text-secondary)' }}
        >
          <CloseIcon size={14} />
        </button>
      </Glass>
    </div>
  );
}

export default SharedBoardBanner;
