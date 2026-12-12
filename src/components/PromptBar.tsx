import { useEffect, useRef } from 'react';
import { Button } from 'glisse';
import { GlassLayer } from './liquid-glass';
import { CloseIcon, SearchIcon } from '../icons/RelicIcons';

interface PromptBarProps {
  query: string;
  onQueryChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onClear: () => void;
  matchCount: number;
  totalCount: number;
  isSearchActive: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

const PROMPT_GLASS_OPTICS = {
  tintColor: '#101010',
  dark: { tintColor: '#101010' },
} as const;

export function PromptBar({
  query,
  onQueryChange,
  onSubmit,
  onClear,
  matchCount,
  totalCount,
  isSearchActive,
  inputRef,
}: PromptBarProps) {
  const formRef = useRef<HTMLFormElement | null>(null);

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
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [inputRef]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(query);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (query) {
        onClear();
      }
      inputRef.current?.blur();
    }
  };

  const showZeroState = isSearchActive && totalCount > 0 && matchCount === 0;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-20 flex flex-col items-center px-4"
      style={{
        bottom: 'calc(var(--edge-inset) + env(safe-area-inset-bottom, 0px))',
      }}
    >
      {/* Filtered empty state directly above prompt bar (better-writing: names query + offers exit) */}
      {showZeroState && (
        <div
          data-glass-host=""
          role="status"
          className="relic-enter pointer-events-auto relative mb-2.5 flex items-center gap-2.5 rounded-full border border-white/15 bg-[#161616]/85 ps-4 pe-2 py-1.5 text-[13px] text-[#C4C4C4] backdrop-blur-md"
        >
          <GlassLayer material="clear" tint={0.74} blur={2} swell={false} optics={PROMPT_GLASS_OPTICS} />
          <span className="truncate max-w-[260px]">
            No references match “{query.trim()}”
          </span>
          <Button size="sm" onClick={onClear}>
            Clear search
          </Button>
        </div>
      )}

      {/* Centered WebGL2 Liquid Glass prompt capsule: matches Save, Library, and Zoom controls */}
      <div
        data-glass-host=""
        data-testid="prompt-bar"
        className="group/prompt pointer-events-auto relative h-[44px] w-full max-w-[560px] rounded-full border border-white/15 bg-[#161616]/85 text-[#F2F2F2] backdrop-blur-md max-md:mb-[54px] md:w-[min(560px,calc(100vw-380px))]"
      >
        {/* First child must be GlassLayer for WebGL2 refraction, bevel & specular rim */}
        <GlassLayer material="clear" tint={0.72} blur={2} swell={false} optics={PROMPT_GLASS_OPTICS} />

        {/* Subtle focus-within monochrome hairline overlay that sits cleanly over WebGL2 glass */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full ring-0 transition-[box-shadow] duration-150 group-focus-within/prompt:ring-[1.5px] group-focus-within/prompt:ring-white/40"
        />

        <form
          ref={formRef}
          onSubmit={handleSubmit}
          role="search"
          aria-label="Search library"
          className="relative z-10 flex h-full w-full items-center gap-2.5 ps-4 pe-2.5"
        >
          <SearchIcon
            size={17}
            className="pointer-events-none shrink-0"
            style={{ color: 'var(--relic-text-secondary)' }}
          />
          <label htmlFor="relic-prompt-input" className="sr-only">
            Search references or run a canvas command
          </label>
          <input
            id="relic-prompt-input"
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search references, #tags, kind:video, or /fit"
            autoComplete="off"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent py-0 text-[16px] sm:text-[14px] leading-normal outline-none placeholder:text-[#A0A0A0]"
            style={{ color: 'var(--relic-text-primary)' }}
            data-testid="prompt-input"
          />

          {isSearchActive && totalCount > 0 && (
            <span
              className="tabular shrink-0 text-[12px]"
              style={{ color: 'var(--relic-text-secondary)' }}
              aria-live="polite"
              data-testid="search-count"
            >
              {matchCount} / {totalCount}
            </span>
          )}

          {query ? (
            <button
              type="button"
              onClick={() => {
                onClear();
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              data-testid="prompt-clear"
              className="relic-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
              style={{ color: 'var(--relic-text-secondary)' }}
            >
              <CloseIcon size={15} />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="hidden sm:inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 font-sans text-[11px]"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.10)',
                color: 'var(--relic-text-secondary)',
              }}
            >
              /
            </kbd>
          )}
        </form>
      </div>
    </div>
  );
}
