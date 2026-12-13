import { useEffect, useState } from 'react';
import { Button } from './RelicPrimitives';
import { GlassLayer } from './liquid-glass/glass-layer';
import { GooeyInput } from './ui/gooey-input';
import claudeLogo from '@lobehub/icons-static-svg/icons/claude.svg?url';
import openaiLogo from '@lobehub/icons-static-svg/icons/openai.svg?url';
import grokLogo from '@lobehub/icons-static-svg/icons/grok.svg?url';
import { ModelPicker } from './ui/model-picker';
import { PromptInput } from './agents/prompt-input';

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
  const [draft, setDraft] = useState('');
  const [model, setModel] = useState('preview');
  const [searchOpen, setSearchOpen] = useState(false);
  const logo = (src: string) => <img src={src} width={16} height={16} alt="" className="relic-model-logo" />;
  const models = [
    { id: 'preview', name: 'Choose model', provider: 'Preview', description: 'AI agent not connected yet' },
    { id: 'claude-opus', name: 'Claude Opus 5.5', provider: 'Anthropic', icon: logo(claudeLogo) },
    { id: 'claude-sonnet', name: 'Claude Sonnet 5.5', provider: 'Anthropic', icon: logo(claudeLogo) },
    { id: 'gpt-5', name: 'GPT-5', provider: 'OpenAI', icon: logo(openaiLogo) },
    { id: 'gpt-5-mini', name: 'GPT-5 mini', provider: 'OpenAI', icon: logo(openaiLogo) },
    { id: 'grok-4', name: 'Grok 4', provider: 'xAI', icon: logo(grokLogo) },
  ];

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
      requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); });
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [inputRef]);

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

      <GooeyInput
        className="pointer-events-auto mb-2"
        value={query}
        onValueChange={onQueryChange}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        inputRef={inputRef}
        placeholder="Search references…"
        collapsedWidth={140}
        expandedWidth={240}
        onSubmit={() => { onSubmit(query); inputRef.current?.blur(); }}
        onEscape={onClear}
      />
      {isSearchActive && totalCount > 0 && <span className="sr-only" aria-live="polite">{matchCount} of {totalCount} references</span>}

      <div data-glass-host="" className="relic-prompt-surface pointer-events-auto relative w-full max-w-[512px] rounded-[24px] border border-white/15 bg-[#161616]/85 text-[#F2F2F2] backdrop-blur-md max-md:mb-[54px] md:w-[min(512px,calc(100vw-380px))]">
        <GlassLayer material="clear" tint={0.72} blur={2} swell={false} optics={{ ...PROMPT_GLASS_OPTICS, cursorLight: false, pointerLight: false }} />
        <PromptInput
          value={draft}
          onValueChange={setDraft}
          placeholder="Ask Relic anything…"
          aria-label="Creative prompt"
          aria-describedby="relic-agent-status"
          className="relic-beui-prompt relative z-10 border-0 bg-transparent text-[#F2F2F2]"
          leadingAction={<ModelPicker models={models} value={model} onChange={setModel} searchable />}
        />
        <span id="relic-agent-status" className="sr-only">AI agent not connected yet. Model selection is a preview.</span>
      </div>
    </div>
  );
}

export default PromptBar;
