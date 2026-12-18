import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from './RelicPrimitives';
import { GooeyInput } from './ui/gooey-input';
import claudeColorLogo from '@lobehub/icons-static-svg/icons/claude-color.svg?url';
import openaiLogo from '@lobehub/icons-static-svg/icons/openai.svg?url';
import { ModelPicker } from './ui/model-picker';
import {
  ArrowUpIcon,
  ContextStackIcon,
  PaperclipIcon,
  RelicMarkIcon,
  StopSquareIcon,
} from '../icons/RelicIcons';
import type { CanvasTheme } from '../canvas/CanvasEngine';
import type { ReferenceItem } from '../types/relic';
import { anticipateSelectionActions, type AnticipatedAction } from '../core/anticipate';
import type { PendingCloudConsent } from '../hooks/useCreativeAgent';

interface PromptBarProps {
  theme?: CanvasTheme;
  inspectorOpen?: boolean;
  contextLabel?: string;
  onOpenCapture?: () => void;
  query: string;
  onQueryChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onClear: () => void;
  matchCount: number;
  totalCount: number;
  isSearchActive: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  selectedCount: number;
  creativeModelId: string;
  onCreativeModelChange: (modelId: string) => void;
  creativeLoading: boolean;
  creativeStatus: string | null;
  pendingConsent: PendingCloudConsent | null;
  onCreativeSubmit: (prompt: string, modelId?: string) => void;
  onCreativeStop: () => void;
  onConfirmCloudConsent: () => void;
  onCancelCloudConsent: () => void;
  selectedItems?: readonly ReferenceItem[];
  allowFetchPreview?: boolean;
  onAnticipatedAction?: (action: AnticipatedAction) => void;
}

export function PromptBar({
  inspectorOpen = false,
  contextLabel = 'Library',
  onOpenCapture,
  query,
  onQueryChange,
  onSubmit,
  onClear,
  matchCount,
  totalCount,
  isSearchActive,
  inputRef,
  selectedCount,
  creativeModelId,
  onCreativeModelChange,
  creativeLoading,
  creativeStatus,
  pendingConsent,
  onCreativeSubmit,
  onCreativeStop,
  onConfirmCloudConsent,
  onCancelCloudConsent,
  selectedItems = [],
  allowFetchPreview = false,
  onAnticipatedAction,
}: PromptBarProps) {
  const anticipatedActions = useMemo(
    () => anticipateSelectionActions(selectedItems, { allowFetchPreview }),
    [allowFetchPreview, selectedItems],
  );
  const [draft, setDraft] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const models = [
    {
      id: 'local-studio',
      name: 'Local Studio',
      provider: 'Offline · On device',
      description: 'Private local direction synthesis · zero network calls',
      icon: <RelicMarkIcon size={15} />,
    },
    {
      id: 'claude-sonnet-4-5',
      name: 'Claude Sonnet 4.5',
      provider: 'Anthropic (Opt-in)',
      description: 'Requires consent & local server key',
      icon: <img src={claudeColorLogo} width={16} height={16} alt="" className="object-contain" />,
    },
    {
      id: 'gpt-5-mini',
      name: 'GPT-5 Mini',
      provider: 'OpenAI (Opt-in)',
      description: 'Requires consent & local server key',
      icon: <img src={openaiLogo} width={15} height={15} alt="" className="relic-model-logo" />,
    },
  ];

  // Auto-size textarea cleanly like Indent.com's desktop composer
  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(168, Math.max(54, el.scrollHeight))}px`;
  }, []);

  useEffect(() => {
    syncTextareaHeight();
  }, [draft, syncTextareaHeight]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      setSearchOpen(true);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [inputRef]);

  const showZeroState = isSearchActive && totalCount > 0 && matchCount === 0;
  const showSearchPill = searchOpen || isSearchActive;
  const showAnticipated =
    anticipatedActions.length > 0 &&
    Boolean(onAnticipatedAction) &&
    !draft.trim() &&
    !creativeLoading &&
    !pendingConsent &&
    !creativeStatus &&
    !showZeroState &&
    !showSearchPill;
  const promptPlaceholder =
    selectedCount > 0
      ? `Ask about ${selectedCount} selected ${selectedCount === 1 ? 'reference' : 'references'}…`
      : 'Ask anything';

  const contextButtonLabel =
    selectedCount > 0
      ? `${selectedCount} selected`
      : isSearchActive
        ? `${matchCount}/${totalCount}`
        : contextLabel;

  const canSubmit = draft.trim().length > 0 && !creativeLoading;

  const submitDraft = () => {
    const clean = draft.trim();
    if (!clean || creativeLoading) return;
    onCreativeSubmit(clean, creativeModelId);
    setDraft('');
  };

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 z-20 flex flex-col items-center px-4 transition-[padding] duration-200 ease-out ${
        inspectorOpen ? 'md:pr-[392px]' : ''
      }`}
      style={{
        bottom: 'calc(var(--edge-inset) + env(safe-area-inset-bottom, 0px))',
      }}
    >
      {/* Explicit Cloud Inference Consent Preview (zero silent network transmission) */}
      {pendingConsent && (
        <div
          role="dialog"
          aria-label="Confirm cloud synthesis"
          data-testid="cloud-consent-banner"
          className="relic-enter pointer-events-auto relative mb-2.5 flex w-full max-w-[640px] flex-col gap-2 rounded-[18px] px-4 py-3 text-[12px] backdrop-blur-md"
          style={{
            backgroundColor: 'var(--relic-card-bg)',
            color: 'var(--relic-text-primary)',
            boxShadow: 'var(--relic-card-shadow)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">Confirm outbound request</span>
            <span className="tabular" style={{ color: 'var(--relic-text-secondary)' }}>
              Est. ≤ ${pendingConsent.preview.estimatedMaxCostUsd.toFixed(3)} / ${pendingConsent.preview.budgetLimitUsd.toFixed(2)} cap
            </span>
          </div>
          <p className="leading-4" style={{ color: 'var(--relic-text-secondary)' }}>
            Send{' '}
            <span className="tabular font-medium" style={{ color: 'var(--relic-text-primary)' }}>
              {pendingConsent.preview.payloadBytes.toLocaleString()} bytes
            </span>{' '}
            ({pendingConsent.preview.referenceCount} references, {pendingConsent.preview.regionCount} marked details,{' '}
            {pendingConsent.preview.confirmedRuleCount} confirmed taste rules) to{' '}
            <span className="font-medium" style={{ color: 'var(--relic-text-primary)' }}>
              {pendingConsent.preview.destinationHost}
            </span>
            .
          </p>
          <div className="flex items-center justify-end gap-2 pt-0.5">
            <Button size="sm" variant="plain" onClick={onCancelCloudConsent} data-testid="cloud-consent-cancel">
              Cancel
            </Button>
            <Button size="sm" variant="filled" onClick={onConfirmCloudConsent} data-testid="cloud-consent-confirm">
              Send and generate
            </Button>
          </div>
        </div>
      )}

      {/* Live agent progress strip (hidden at rest) */}
      {creativeStatus && !pendingConsent && (
        <div
          role="status"
          data-testid="creative-status-strip"
          className="relic-enter pointer-events-auto relative mb-2.5 flex items-center gap-2.5 rounded-full px-3.5 py-1.5 text-[12px] backdrop-blur-md"
          style={{
            backgroundColor: 'var(--relic-card-bg)',
            color: 'var(--relic-text-secondary)',
            boxShadow: 'var(--relic-prompt-shadow)',
          }}
        >
          <span className="truncate max-w-[380px]">{creativeStatus}</span>
        </div>
      )}

      {/* Filtered empty state directly above prompt bar (better-writing: names query + offers exit) */}
      {showZeroState && (
        <div
          role="status"
          className="relic-enter pointer-events-auto relative mb-2.5 flex items-center gap-2.5 rounded-full ps-4 pe-2 py-1.5 text-[13px] backdrop-blur-md"
          style={{
            backgroundColor: 'var(--relic-card-bg)',
            color: 'var(--relic-text-secondary)',
            boxShadow: 'var(--relic-prompt-shadow)',
          }}
        >
          <span className="truncate max-w-[260px]">No references match “{query.trim()}”</span>
          <Button size="sm" onClick={onClear}>
            Clear search
          </Button>
        </div>
      )}

      {/* Search pill appears on demand via `/` shortcut or context button so resting bar stays pure */}
      {showSearchPill && (
        <GooeyInput
          className="relic-enter pointer-events-auto mb-2.5"
          value={query}
          onValueChange={onQueryChange}
          open={searchOpen}
          onOpenChange={(next) => {
            setSearchOpen(next);
          }}
          inputRef={inputRef}
          placeholder="Search references…"
          collapsedWidth={140}
          expandedWidth={260}
          onSubmit={() => {
            onSubmit(query);
            inputRef.current?.blur();
          }}
          onEscape={() => {
            onClear();
            setSearchOpen(false);
          }}
        />
      )}
      {isSearchActive && totalCount > 0 && (
        <span className="sr-only" aria-live="polite">
          {matchCount} of {totalCount} references
        </span>
      )}

      {/* Whisper-quiet anticipatory bar (like SMS 2FA autofill: appears only for selection, vanishes on type) */}
      {showAnticipated && onAnticipatedAction && (
        <div
          role="group"
          aria-label="Suggested next actions"
          data-testid="anticipate-strip"
          style={{
            transformOrigin: 'bottom center',
            backgroundColor: 'var(--relic-card-bg)',
            boxShadow: 'var(--relic-prompt-shadow)',
          }}
          className="relic-enter pointer-events-auto mb-2 inline-flex max-w-[min(672px,calc(100vw-32px))] items-center gap-0.5 rounded-[11px] p-[3px] backdrop-blur-md"
        >
          {anticipatedActions.map((action, idx) => (
            <div key={action.id} className="inline-flex min-w-0 items-center">
              {idx > 0 && (
                <span
                  aria-hidden="true"
                  className="mx-0.5 h-3.5 w-px shrink-0"
                  style={{ backgroundColor: 'var(--relic-hairline)' }}
                />
              )}
              <button
                type="button"
                data-testid={`anticipate-${action.kind}`}
                onClick={() => onAnticipatedAction(action)}
                className="relic-btn h-[26px] max-w-[240px] truncate whitespace-nowrap rounded-[8px] px-2.5 text-[12px] font-medium"
                style={{
                  color: action.primary ? 'var(--relic-text-primary)' : 'var(--relic-text-secondary)',
                }}
              >
                {action.label}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Wide Indent.com-inspired floating prompt composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitDraft();
        }}
        data-testid="wide-prompt-bar"
        className={`relic-indent-prompt pointer-events-auto relative flex w-full max-w-[672px] flex-col max-md:mb-[58px] ${
          inspectorOpen
            ? 'md:w-[min(640px,calc(100vw-536px))]'
            : 'md:w-[min(672px,calc(100vw-384px))]'
        }`}
      >
        <textarea
          ref={textareaRef}
          id="relic-creative-prompt"
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submitDraft();
            } else if (e.key === 'Escape') {
              e.currentTarget.blur();
            }
          }}
          placeholder={promptPlaceholder}
          aria-label="Creative direction prompt"
          aria-describedby="relic-agent-status"
          data-testid="creative-prompt-input"
          className="relic-scroll min-h-[54px] max-h-[168px] w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-[16px] sm:text-[14.5px] leading-[22px] outline-none"
        />

        <div className="flex h-[46px] items-center justify-between gap-2 px-2.5 pb-2">
          {/* Bottom-left: Attach paperclip + workspace/selection context pill */}
          <div className="flex min-w-0 items-center gap-1">
            {onOpenCapture && (
              <button
                type="button"
                onClick={onOpenCapture}
                aria-label="Attach or save reference"
                title="Save link, file, note, or folder (N)"
                data-testid="prompt-attach-btn"
                className="relic-btn flex size-8 shrink-0 items-center justify-center rounded-[9px]"
                style={{ color: 'var(--relic-text-secondary)' }}
              >
                <PaperclipIcon size={16} />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSearchOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    requestAnimationFrame(() => {
                      inputRef.current?.focus();
                      inputRef.current?.select();
                    });
                  }
                  return next;
                });
              }}
              aria-expanded={searchOpen}
              aria-label={`Search canvas references in ${contextLabel}`}
              title="Search & filter references (/)"
              data-testid="prompt-context-btn"
              className="relic-btn flex h-8 max-w-[180px] items-center gap-1.5 rounded-[9px] px-2 text-[13px] font-medium"
              style={{
                color:
                  isSearchActive || selectedCount > 0
                    ? 'var(--relic-text-primary)'
                    : 'var(--relic-text-secondary)',
                backgroundColor: isSearchActive ? 'var(--relic-active-bg)' : 'transparent',
              }}
            >
              <ContextStackIcon size={15} />
              <span className="truncate">{contextButtonLabel}</span>
            </button>
          </div>

          {/* Bottom-right: Model picker right next to rounded-square send button (Indent desktop layout) */}
          <div className="flex shrink-0 items-center gap-1.5">
            <ModelPicker
              models={models}
              value={creativeModelId}
              onChange={onCreativeModelChange}
              searchable
            />

            {creativeLoading ? (
              <button
                type="button"
                onClick={onCreativeStop}
                aria-label="Stop generating"
                title="Stop generating"
                data-testid="prompt-stop-btn"
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[10px] transition-transform active:scale-95"
                style={{
                  backgroundColor: 'var(--relic-send-active-bg)',
                  color: 'var(--relic-send-active-ink)',
                }}
              >
                <StopSquareIcon size={14} />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSubmit}
                aria-label="Send prompt"
                title="Send prompt (Enter)"
                data-testid="prompt-submit-btn"
                className="flex size-8 shrink-0 items-center justify-center rounded-[10px] transition-[background-color,color,transform] duration-150 enabled:cursor-pointer enabled:active:scale-95 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: canSubmit
                    ? 'var(--relic-send-active-bg)'
                    : 'var(--relic-send-idle-bg)',
                  color: canSubmit
                    ? 'var(--relic-send-active-ink)'
                    : 'var(--relic-send-idle-ink)',
                }}
              >
                <ArrowUpIcon size={16} />
              </button>
            )}
          </div>
        </div>

        <span id="relic-agent-status" className="sr-only">
          {creativeModelId === 'local-studio'
            ? 'Local Studio runs privately offline on this device.'
            : 'Cloud models ask for explicit confirmation before sending context.'}
        </span>
      </form>
    </div>
  );
}

export default PromptBar;
