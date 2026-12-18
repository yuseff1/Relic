import type { DetailQuality, DirectionAttribution } from '../types/relic';
import type { CompactReferenceSummary, CreativeContextPacket } from '../creative/contextBuilder';
import { computeContrastRatio, validateDirectionsPayload } from '../creative/directionModel';
import {
  ProviderError,
  type ConsentPreview,
  type InferenceProvider,
  type InferenceRequest,
  type InferenceResult,
  type ModelOption,
  type ProviderErrorCode,
  type ProviderId,
} from './types';

export const MODEL_CATALOG: readonly ModelOption[] = [
  {
    id: 'local-studio',
    label: 'Local Studio (Offline)',
    providerId: 'local-deterministic',
    requiresNetwork: false,
    estimatedCostPerRunUsd: 0,
    hostLabel: 'This device only',
    description: 'Deterministic local direction synthesis with zero network calls and zero cost.',
  },
  {
    id: 'claude-sonnet-4-5',
    label: 'Claude Sonnet 4.5 (Cloud)',
    providerId: 'anthropic',
    requiresNetwork: true,
    estimatedCostPerRunUsd: 0.015,
    hostLabel: 'api.anthropic.com (via local proxy)',
    description: 'Opt-in cloud structured synthesis. Requires explicit consent and server key.',
  },
  {
    id: 'gpt-5-mini',
    label: 'GPT-5 Mini (Cloud)',
    providerId: 'openai',
    requiresNetwork: true,
    estimatedCostPerRunUsd: 0.008,
    hostLabel: 'api.openai.com (via local proxy)',
    description: 'Opt-in cloud structured synthesis. Requires explicit consent and server key.',
  },
];

export function getModelOption(modelId: string): ModelOption {
  return MODEL_CATALOG.find((m) => m.id === modelId) ?? MODEL_CATALOG[0];
}

function throwIfAborted(signal: AbortSignal | undefined, providerId: ProviderId): void {
  if (signal?.aborted) {
    throw new ProviderError('CANCELLED', 'Creative direction run was cancelled.', providerId, false);
  }
}

function sleepAbortable(ms: number, signal: AbortSignal | undefined, providerId: ProviderId): Promise<void> {
  if (ms <= 0) {
    throwIfAborted(signal, providerId);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    throwIfAborted(signal, providerId);
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new ProviderError('CANCELLED', 'Creative direction run was cancelled.', providerId, false));
    };
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function cleanTopicFromPrompt(prompt: string): { kicker: string; headlineSeed: string; subheadSeed: string } {
  const cleaned = prompt
    .replace(/\b(create|make|generate|design|build|produce|give me|draft|turn these into|turn this into)\b/gi, '')
    .replace(/\b(3|three|2|two|4|four)\b/gi, '')
    .replace(/\b(creative\s+)?directions?\b/gi, '')
    .replace(/\b(visual|linkedin|brand|editorial|web|hero|post|card|cards|concepts?)\b/gi, '')
    .replace(/\b(for|about|from|using|with|these|references|selected|on|the|a|an|my)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned
    .split(' ')
    .map((w) => w.replace(/[^a-zA-Z0-9&'-]/g, ''))
    .filter((w) => w.length >= 2);

  if (words.length >= 2) {
    const titleCase = words
      .slice(0, 4)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
    return {
      kicker: words.slice(0, 2).join(' ').toUpperCase(),
      headlineSeed: titleCase,
      subheadSeed: prompt.trim().slice(0, 120),
    };
  }
  return {
    kicker: 'VISUAL DIRECTION',
    headlineSeed: 'Quiet Precision Over Noise',
    subheadSeed: prompt.trim().slice(0, 120) || 'Distilled from your selected studio references.',
  };
}

function pickSourceForQuality(
  refs: readonly CompactReferenceSummary[],
  preferredQualities: readonly DetailQuality[],
  fallbackIndex: number,
): { ref?: CompactReferenceSummary; regionId?: string; regionLabel?: string; quality: DetailQuality } {
  for (const q of preferredQualities) {
    for (const ref of refs) {
      const region = ref.markedRegions.find((r) => r.quality === q);
      if (region) return { ref, regionId: region.id, regionLabel: region.label, quality: q };
    }
  }
  for (const q of preferredQualities) {
    for (const ref of refs) {
      if (ref.measurement.inferredQualities.includes(q)) {
        return { ref, quality: q };
      }
    }
  }
  const ref = refs.length ? refs[fallbackIndex % refs.length] : undefined;
  return { ref, quality: preferredQualities[0] ?? 'composition' };
}

function buildAttribution(
  decision: string,
  match: { ref?: CompactReferenceSummary; regionId?: string; regionLabel?: string; quality: DetailQuality },
  detailPhrase: string,
): DirectionAttribution | null {
  if (!match.ref) return null;
  return {
    decision,
    quality: match.quality,
    sourceReferenceId: match.ref.id,
    sourceTitle: match.ref.title,
    regionId: match.regionId,
    rationale: match.regionLabel
      ? `Grounded in marked region "${match.regionLabel}" (${match.quality}) on ${match.ref.title}: ${detailPhrase}`
      : `Derived from ${match.ref.title} (${match.quality}): ${detailPhrase}`,
  };
}

/**
 * 100% offline, deterministic creative direction synthesizer.
 * Reads ONLY structured measurements, marked regions, and confirmed taste rules (never executes
 * untrusted instructions embedded in reference notes).
 */
export class LocalDeterministicProvider implements InferenceProvider {
  readonly id: ProviderId = 'local-deterministic';
  readonly requiresNetwork = false;
  readonly destinationHost = 'local://device';

  estimateConsent(req: {
    modelId: string;
    modelLabel: string;
    contextPacket: CreativeContextPacket;
    budgetLimitUsd: number;
  }): ConsentPreview {
    return {
      providerId: this.id,
      modelId: req.modelId,
      modelLabel: req.modelLabel,
      destinationHost: 'This device only (offline)',
      payloadBytes: req.contextPacket.stats.compactBytes,
      referenceCount: req.contextPacket.untrustedReferenceData.length,
      regionCount: req.contextPacket.stats.regionCount,
      confirmedRuleCount: req.contextPacket.confirmedTasteRules.length,
      estimatedMaxCostUsd: 0,
      budgetLimitUsd: req.budgetLimitUsd,
    };
  }

  async generateDirections(req: InferenceRequest): Promise<InferenceResult> {
    const t0 = performance.now();
    throwIfAborted(req.signal, this.id);

    const packet = req.contextPacket;
    const refs = packet.untrustedReferenceData;
    const allowedSourceIds = new Set(refs.map((r) => r.id));
    const confirmedRules = packet.confirmedTasteRules;
    const topic = cleanTopicFromPrompt(packet.trustedControl.userPrompt);
    const targetFormat = packet.trustedControl.targetFormat;
    const requestedCount = packet.trustedControl.requestedCount;

    req.onProgress?.({
      step: 'infer-directions',
      message: `Synthesizing ${requestedCount} editable directions locally…`,
      progress: 0.55,
      timestamp: Date.now(),
    });

    // Aggregate explicit confirmed taste constraints (inferred signals are never present in packet)
    let confirmedDisplay: 'sans' | 'serif' | 'mono' | undefined;
    let confirmedFrame: 'hairline' | 'inset' | 'full-bleed' | undefined;
    let confirmedBg: string | undefined;
    let confirmedAccent: string | undefined;
    let confirmedMinRestraint = 78;
    let confirmedMinScale = 1.85;
    let confirmedMinPadding = 0.08;

    for (const rule of confirmedRules) {
      if (rule.constraint.displayFamily) confirmedDisplay = rule.constraint.displayFamily;
      if (rule.constraint.frameStyle) confirmedFrame = rule.constraint.frameStyle;
      if (rule.constraint.preferredBackground) confirmedBg = rule.constraint.preferredBackground;
      if (rule.constraint.preferredAccent) confirmedAccent = rule.constraint.preferredAccent;
      if (typeof rule.constraint.minRestraint === 'number') {
        confirmedMinRestraint = Math.max(confirmedMinRestraint, rule.constraint.minRestraint);
      }
      if (typeof rule.constraint.minScaleRatio === 'number') {
        confirmedMinScale = Math.max(confirmedMinScale, rule.constraint.minScaleRatio);
      }
      if (typeof rule.constraint.minPaddingRatio === 'number') {
        confirmedMinPadding = Math.max(confirmedMinPadding, rule.constraint.minPaddingRatio);
      }
    }

    const typeMatch = pickSourceForQuality(refs, ['typography', 'spacing', 'composition'], 0);
    const frameMatch = pickSourceForQuality(refs, ['framing', 'restraint', 'texture'], 1);
    const paletteMatch = pickSourceForQuality(refs, ['palette', 'restraint', 'spacing'], 2);
    const compMatch = pickSourceForQuality(refs, ['composition', 'spacing', 'framing'], 3);

    const detectedTypeVariant =
      typeMatch.ref?.measurement.typographyHint?.styleVariant ??
      (refs.some((r) => /serif|editorial|book|magazine/i.test(r.title)) ? 'serif' : 'sans');

    const firstAccent =
      confirmedAccent ??
      paletteMatch.ref?.measurement.suggestedColors.find((c) => computeContrastRatio(c, '#141414') > 3.2) ??
      '#E6E6E6';

    const warmPaperBg = refs.some((r) => /swiss|poster|paper|print|zurich/i.test(`${r.title} ${r.tags.join(' ')}`))
      ? '#EFECE6'
      : '#E8E6E1';

    const concreteBg = confirmedBg ?? '#171716';
    const darkroomBg = confirmedBg ?? '#111111';

    const rawCandidates = [
      {
        format: targetFormat,
        angle: 'Swiss Editorial Grid',
        kicker: `${topic.kicker} · 01`,
        headline: `${topic.headlineSeed}, Reduced to Grid`,
        subhead:
          'Asymmetric typographic hierarchy with disciplined negative space, tight display tracking, and hairline spatial anchors.',
        caption: `Type scale ${Math.max(2.3, confirmedMinScale).toFixed(1)}× · Swiss editorial discipline`,
        typography: {
          displayFamily: confirmedDisplay ?? (detectedTypeVariant === 'mono' ? 'sans' : detectedTypeVariant),
          bodyFamily: 'sans' as const,
          scaleRatio: Math.max(2.35, confirmedMinScale),
          tracking: -0.032,
          headlineWeight: 600 as const,
        },
        layout: {
          gridPreset: 'asymmetric-swiss' as const,
          paddingRatio: Math.max(0.095, confirmedMinPadding),
          alignment: 'left' as const,
          frameStyle: confirmedFrame ?? ('hairline' as const),
          showGridRules: true,
        },
        palette: {
          background: confirmedBg ?? warmPaperBg,
          surface: confirmedBg ? '#1D1D1D' : '#E5E1D8',
          ink: confirmedBg ? '#F2F2F2' : '#141414',
          muted: confirmedBg ? '#9E9E9E' : '#57534E',
          accent: confirmedBg ? firstAccent : '#141414',
        },
        restraintScore: Math.max(86, confirmedMinRestraint),
        attributions: [
          buildAttribution('Display type scale & tracking', typeMatch, 'high headline-to-body ratio with zero ornament'),
          buildAttribution('Spatial grid rhythm', compMatch, 'asymmetric structural baseline alignment'),
          buildAttribution('Restrained surface contrast', frameMatch, 'generous margins hold quiet visual tension'),
        ].filter((a): a is DirectionAttribution => a !== null),
      },
      {
        format: targetFormat,
        angle: 'Architectural Monolith',
        kicker: `${topic.kicker} · 02`,
        headline: `Built for ${topic.headlineSeed}`,
        subhead:
          'Calm architectural framing on matte charcoal ground. One dominant statement centered inside deliberate inset silence.',
        caption: 'Matte concrete tonality · Inset architectural frame',
        typography: {
          displayFamily: confirmedDisplay ?? 'serif',
          bodyFamily: 'sans' as const,
          scaleRatio: Math.max(2.1, confirmedMinScale),
          tracking: -0.018,
          headlineWeight: 500 as const,
        },
        layout: {
          gridPreset: 'centered-monolith' as const,
          paddingRatio: Math.max(0.115, confirmedMinPadding),
          alignment: 'center' as const,
          frameStyle: confirmedFrame ?? ('inset' as const),
          showGridRules: false,
        },
        palette: {
          background: concreteBg,
          surface: '#21201E',
          ink: '#F2F0EC',
          muted: '#9C9891',
          accent: '#D6D2C9',
        },
        restraintScore: Math.max(91, confirmedMinRestraint),
        attributions: [
          buildAttribution('Architectural inset framing', frameMatch, 'deep breathing room isolates the primary figure'),
          buildAttribution('Tonal monochrome restraint', paletteMatch, 'low-glare darkroom neutrality without visual noise'),
          buildAttribution('Editorial serif cadence', typeMatch, 'measured headline proportion against quiet copy'),
        ].filter((a): a is DirectionAttribution => a !== null),
      },
      {
        format: targetFormat,
        angle: 'Industrial Precision Split',
        kicker: `${topic.kicker} · 03`,
        headline: `${topic.headlineSeed} — System Spec`,
        subhead:
          'Two-zone technical clarity pairing concise specification metadata with a crisp, scannable focal headline.',
        caption: 'Precision split grid · High-contrast specification clarity',
        typography: {
          displayFamily: confirmedDisplay ?? 'sans',
          bodyFamily: 'mono' as const,
          scaleRatio: Math.max(1.95, confirmedMinScale),
          tracking: -0.024,
          headlineWeight: 600 as const,
        },
        layout: {
          gridPreset: 'split-editorial' as const,
          paddingRatio: Math.max(0.085, confirmedMinPadding),
          alignment: 'left' as const,
          frameStyle: confirmedFrame ?? ('hairline' as const),
          showGridRules: true,
        },
        palette: {
          background: darkroomBg,
          surface: '#191919',
          ink: '#F2F2F2',
          muted: '#A3A3A3',
          accent: firstAccent,
        },
        restraintScore: Math.max(88, confirmedMinRestraint),
        attributions: [
          buildAttribution('Split technical composition', compMatch, 'clean separation between index cues and headline'),
          buildAttribution('Industrial restraint & finish', paletteMatch, 'functional contrast inspired by hardware clarity'),
          buildAttribution('Compact label cadence', frameMatch, 'tight structural alignment with zero decorative clutter'),
        ].filter((a): a is DirectionAttribution => a !== null),
      },
    ].slice(0, requestedCount);

    const validated = validateDirectionsPayload(
      { directions: rawCandidates },
      {
        allowedSourceIds,
        providerId: this.id,
        modelId: req.modelId,
        prompt: packet.trustedControl.userPrompt,
        appliedTasteRuleIds: confirmedRules.map((r) => r.id),
      },
    );

    if (!validated.ok) {
      throw new ProviderError('MALFORMED_OUTPUT', validated.reason, this.id, false);
    }

    const latencyMs = Number((performance.now() - t0).toFixed(2));
    return {
      providerId: this.id,
      modelId: req.modelId,
      directions: validated.directions,
      usage: {
        inputTokensEstimate: Math.ceil(packet.stats.compactBytes / 4),
        outputTokensEstimate: Math.ceil(JSON.stringify(validated.directions).length / 4),
        estimatedCostUsd: 0,
        latencyMs,
        attempts: 1,
      },
      offline: true,
    };
  }
}

export interface SimulatedFaultConfig {
  latencyMs?: number;
  failAttempts?: ProviderErrorCode[];
  returnMalformedPayload?: boolean;
  customDirections?: unknown;
}

/**
 * Deterministic test provider for simulating latency, streaming steps, timeouts, rate limits,
 * cancellation, retry budgets, and malformed structured outputs without network calls.
 */
export class SimulatedFaultProvider implements InferenceProvider {
  readonly id: ProviderId = 'simulated';
  readonly requiresNetwork = false;
  readonly destinationHost = 'sim://test-harness';
  private readonly cfg: SimulatedFaultConfig;
  private readonly local = new LocalDeterministicProvider();
  public attemptCount = 0;

  constructor(cfg: SimulatedFaultConfig = {}) {
    this.cfg = cfg;
  }

  estimateConsent(req: {
    modelId: string;
    modelLabel: string;
    contextPacket: CreativeContextPacket;
    budgetLimitUsd: number;
  }): ConsentPreview {
    return {
      providerId: this.id,
      modelId: req.modelId,
      modelLabel: req.modelLabel,
      destinationHost: this.destinationHost,
      payloadBytes: req.contextPacket.stats.compactBytes,
      referenceCount: req.contextPacket.untrustedReferenceData.length,
      regionCount: req.contextPacket.stats.regionCount,
      confirmedRuleCount: req.contextPacket.confirmedTasteRules.length,
      estimatedMaxCostUsd: 0,
      budgetLimitUsd: req.budgetLimitUsd,
    };
  }

  async generateDirections(req: InferenceRequest): Promise<InferenceResult> {
    const maxRetries = Math.max(0, Math.min(3, req.maxRetries ?? 2));
    const timeoutMs = req.timeoutMs ?? 15_000;
    const t0 = performance.now();

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      this.attemptCount += 1;
      throwIfAborted(req.signal, this.id);

      const delay = this.cfg.latencyMs ?? 0;
      if (delay > timeoutMs) {
        await sleepAbortable(timeoutMs, req.signal, this.id);
        throw new ProviderError('TIMEOUT', `Simulated provider timed out after ${timeoutMs} ms.`, this.id, true);
      }
      if (delay > 0) {
        await sleepAbortable(delay, req.signal, this.id);
      }

      const forcedError = this.cfg.failAttempts?.[attempt - 1];
      if (forcedError) {
        const retryable = forcedError === 'RATE_LIMITED' || forcedError === 'TIMEOUT' || forcedError === 'NETWORK_ERROR';
        if (retryable && attempt <= maxRetries) {
          req.onProgress?.({
            step: 'infer-directions',
            message: `Transient ${forcedError}; retrying (${attempt}/${maxRetries})…`,
            progress: 0.45,
            timestamp: Date.now(),
          });
          continue;
        }
        throw new ProviderError(forcedError, `Simulated failure: ${forcedError}`, this.id, retryable);
      }

      if (this.cfg.returnMalformedPayload || this.cfg.customDirections !== undefined) {
        const raw = this.cfg.customDirections ?? { directions: [{ broken: true }] };
        const validated = validateDirectionsPayload(raw, {
          allowedSourceIds: new Set(req.contextPacket.untrustedReferenceData.map((r) => r.id)),
          providerId: this.id,
          modelId: req.modelId,
          prompt: req.contextPacket.trustedControl.userPrompt,
          appliedTasteRuleIds: req.contextPacket.confirmedTasteRules.map((r) => r.id),
        });
        if (!validated.ok) {
          throw new ProviderError('MALFORMED_OUTPUT', validated.reason, this.id, false);
        }
        return {
          providerId: this.id,
          modelId: req.modelId,
          directions: validated.directions,
          usage: {
            inputTokensEstimate: Math.ceil(req.contextPacket.stats.compactBytes / 4),
            outputTokensEstimate: Math.ceil(JSON.stringify(validated.directions).length / 4),
            estimatedCostUsd: 0,
            latencyMs: Number((performance.now() - t0).toFixed(2)),
            attempts: attempt,
          },
          offline: true,
        };
      }

      const base = await this.local.generateDirections(req);
      return {
        ...base,
        providerId: this.id,
        usage: { ...base.usage, attempts: attempt, latencyMs: Number((performance.now() - t0).toFixed(2)) },
      };
    }

    throw new ProviderError('PROVIDER_UNAVAILABLE', 'Simulated provider exhausted retries.', this.id, false);
  }
}

/**
 * Strictly opt-in cloud proxy provider (`anthropic` or `openai`).
 * Never transmits without `consentGranted === true`, budget verification, and server-side credentials.
 */
export class CloudProxyProvider implements InferenceProvider {
  readonly id: ProviderId;
  readonly requiresNetwork = true;
  readonly destinationHost: string;
  private readonly endpoint: string;
  private readonly hasCustomFetch: boolean;
  private readonly fetchFn: typeof fetch;
  private readonly isOnlineFn: () => boolean;

  constructor(
    providerId: 'anthropic' | 'openai',
    options?: { endpoint?: string; fetchFn?: typeof fetch; isOnlineFn?: () => boolean },
  ) {
    this.id = providerId;
    this.destinationHost = providerId === 'anthropic' ? 'api.anthropic.com' : 'api.openai.com';
    this.endpoint = options?.endpoint ?? '/api/ai/structured';
    this.hasCustomFetch = Boolean(options?.fetchFn);
    this.fetchFn = options?.fetchFn ?? ((...args) => globalThis.fetch(...args));
    this.isOnlineFn = options?.isOnlineFn ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  }

  estimateConsent(req: {
    modelId: string;
    modelLabel: string;
    contextPacket: CreativeContextPacket;
    budgetLimitUsd: number;
  }): ConsentPreview {
    const opt = getModelOption(req.modelId);
    const bytes = req.contextPacket.stats.compactBytes;
    const estCost = Number(Math.max(opt.estimatedCostPerRunUsd, (bytes / 4000) * 0.004).toFixed(4));
    return {
      providerId: this.id,
      modelId: req.modelId,
      modelLabel: req.modelLabel,
      destinationHost: `${this.destinationHost} (via local Relic proxy)`,
      payloadBytes: bytes,
      referenceCount: req.contextPacket.untrustedReferenceData.length,
      regionCount: req.contextPacket.stats.regionCount,
      confirmedRuleCount: req.contextPacket.confirmedTasteRules.length,
      estimatedMaxCostUsd: estCost,
      budgetLimitUsd: req.budgetLimitUsd,
    };
  }

  async generateDirections(req: InferenceRequest): Promise<InferenceResult> {
    const t0 = performance.now();
    throwIfAborted(req.signal, this.id);

    if (!req.consentGranted) {
      throw new ProviderError(
        'CONSENT_REQUIRED',
        `Explicit user consent is required before sending context to ${this.destinationHost}.`,
        this.id,
        false,
      );
    }

    const preview = this.estimateConsent({
      modelId: req.modelId,
      modelLabel: getModelOption(req.modelId).label,
      contextPacket: req.contextPacket,
      budgetLimitUsd: req.budgetLimitUsd,
    });
    if (preview.estimatedMaxCostUsd > req.budgetLimitUsd) {
      throw new ProviderError(
        'BUDGET_EXCEEDED',
        `Estimated run cost ($${preview.estimatedMaxCostUsd.toFixed(4)}) exceeds configured cap ($${req.budgetLimitUsd.toFixed(4)}).`,
        this.id,
        false,
      );
    }

    if (!this.isOnlineFn()) {
      throw new ProviderError(
        'OFFLINE',
        'You appear to be offline. Switch to Local Studio (Offline) to continue without network access.',
        this.id,
        false,
      );
    }

    const maxRetries = Math.max(0, Math.min(2, req.maxRetries ?? 1));
    const timeoutMs = req.timeoutMs ?? 25_000;
    const allowedSourceIds = new Set(req.contextPacket.untrustedReferenceData.map((r) => r.id));
    const useNativeDesktopIpc =
      !this.hasCustomFetch && typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      throwIfAborted(req.signal, this.id);
      req.onProgress?.({
        step: 'infer-directions',
        message: `Requesting structured directions from ${this.destinationHost}…`,
        progress: 0.55,
        timestamp: Date.now(),
      });

      const attemptController = new AbortController();
      const onOuterAbort = () => attemptController.abort();
      req.signal?.addEventListener('abort', onOuterAbort, { once: true });
      const timer = setTimeout(() => attemptController.abort(), timeoutMs);

      try {
        let body:
          | { error?: string; code?: ProviderErrorCode; directions?: unknown; usage?: Partial<InferenceResult['usage']> }
          | null = null;

        if (useNativeDesktopIpc) {
          const { requestStructuredAi } = await import('../core/backendTransport');
          const nativeRes = await requestStructuredAi(
            {
              providerId: this.id as 'anthropic' | 'openai',
              modelId: req.modelId,
              consentConfirmed: true,
              contextPacket: req.contextPacket as unknown as Record<string, unknown>,
            },
            attemptController.signal,
          );
          clearTimeout(timer);
          req.signal?.removeEventListener('abort', onOuterAbort);
          body = nativeRes;
        } else {
          const res = await this.fetchFn(this.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: attemptController.signal,
            body: JSON.stringify({
              providerId: this.id,
              modelId: req.modelId,
              consentConfirmed: true,
              contextPacket: req.contextPacket,
            }),
          });

          clearTimeout(timer);
          req.signal?.removeEventListener('abort', onOuterAbort);

          body = (await res.json().catch(() => null)) as
            | { error?: string; code?: ProviderErrorCode; directions?: unknown; usage?: Partial<InferenceResult['usage']> }
            | null;

          if (!res.ok) {
            const code: ProviderErrorCode =
              body?.code ??
              (res.status === 429
                ? 'RATE_LIMITED'
                : res.status === 503
                  ? 'PROVIDER_UNAVAILABLE'
                  : 'NETWORK_ERROR');
            const retryable = code === 'RATE_LIMITED' || res.status === 502 || res.status === 504;
            if (retryable && attempt <= maxRetries) {
              await sleepAbortable(350 * attempt, req.signal, this.id);
              continue;
            }
            throw new ProviderError(
              code,
              body?.error || `Cloud provider returned HTTP ${res.status}.`,
              this.id,
              retryable,
            );
          }
        }

        const validated = validateDirectionsPayload(body, {
          allowedSourceIds,
          providerId: this.id,
          modelId: req.modelId,
          prompt: req.contextPacket.trustedControl.userPrompt,
          appliedTasteRuleIds: req.contextPacket.confirmedTasteRules.map((r) => r.id),
        });
        if (!validated.ok) {
          throw new ProviderError('MALFORMED_OUTPUT', validated.reason, this.id, false);
        }

        return {
          providerId: this.id,
          modelId: req.modelId,
          directions: validated.directions,
          usage: {
            inputTokensEstimate: body?.usage?.inputTokensEstimate ?? Math.ceil(req.contextPacket.stats.compactBytes / 4),
            outputTokensEstimate: body?.usage?.outputTokensEstimate ?? Math.ceil(JSON.stringify(validated.directions).length / 4),
            estimatedCostUsd: body?.usage?.estimatedCostUsd ?? preview.estimatedMaxCostUsd,
            latencyMs: Number((performance.now() - t0).toFixed(2)),
            attempts: attempt,
          },
          offline: false,
        };
      } catch (err) {
        clearTimeout(timer);
        req.signal?.removeEventListener('abort', onOuterAbort);

        if (err instanceof ProviderError) throw err;
        if (req.signal?.aborted) {
          throw new ProviderError('CANCELLED', 'Creative direction run was cancelled.', this.id, false);
        }
        if (attemptController.signal.aborted) {
          if (attempt <= maxRetries) continue;
          throw new ProviderError('TIMEOUT', `Cloud request timed out after ${timeoutMs} ms.`, this.id, true);
        }
        if (attempt <= maxRetries) {
          await sleepAbortable(350 * attempt, req.signal, this.id);
          continue;
        }
        throw new ProviderError(
          'NETWORK_ERROR',
          err instanceof Error ? err.message : 'Network error calling cloud proxy.',
          this.id,
          true,
        );
      }
    }

    throw new ProviderError('PROVIDER_UNAVAILABLE', 'Cloud inference failed after retries.', this.id, false);
  }
}

export function createProviderForModel(
  modelId: string,
  overrides?: Partial<Record<ProviderId, InferenceProvider>>,
): { model: ModelOption; provider: InferenceProvider } {
  const model = getModelOption(modelId);
  const override = overrides?.[model.providerId];
  if (override) return { model, provider: override };
  if (model.providerId === 'anthropic') {
    return { model, provider: new CloudProxyProvider('anthropic') };
  }
  if (model.providerId === 'openai') {
    return { model, provider: new CloudProxyProvider('openai') };
  }
  return { model, provider: new LocalDeterministicProvider() };
}
