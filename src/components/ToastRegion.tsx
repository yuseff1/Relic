import { Button, Glass } from './RelicPrimitives';
import type { ToastNotice } from '../types/relic';
import { CloseIcon, WarningIcon } from '../icons/RelicIcons';

interface ToastRegionProps {
  toast: ToastNotice | null;
  onDismiss: () => void;
}

/**
 * Permanently mounted polite live region (better-accessibility: mount empty region before updating text).
 */
export function ToastRegion({ toast, onDismiss }: ToastRegionProps) {
  return (
    <div
      role={toast?.tone === 'error' ? 'alert' : 'status'}
      aria-live={toast?.tone === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-0 top-[72px] sm:top-[24px] z-40 flex justify-center px-3 sm:px-4"
    >
      {toast && (
        <Glass
          variant="regular"
          tint={toast.tone === 'error' ? '#FF6467' : undefined}
          data-testid="relic-toast"
          style={{ borderRadius: 9999 }}
          className="relic-enter pointer-events-auto flex max-w-[min(440px,calc(100vw-24px))] items-center gap-2.5 ps-4 pe-2 py-1.5 text-[13px] text-[var(--relic-text-primary)]"
        >
          {toast.tone === 'error' && (
            <WarningIcon size={15} style={{ color: 'var(--relic-error)' }} />
          )}
          <span className="min-w-0 leading-snug">{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <Button
              size="sm"
              onClick={() => {
                toast.onAction?.();
                onDismiss();
              }}
            >
              {toast.actionLabel}
            </Button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notice"
            className="relic-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
            style={{ color: 'var(--relic-text-secondary)' }}
          >
            <CloseIcon size={14} />
          </button>
        </Glass>
      )}
    </div>
  );
}

export default ToastRegion;

