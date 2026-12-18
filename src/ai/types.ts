import type { CreativeDirectionSpec } from '../types/relic';
import type { CreativeContextPacket } from '../creative/contextBuilder';

export type ProviderId = 'local-deterministic' | 'simulated' | 'anthropic' | 'openai';

export type ProviderErrorCode =
  | 'OFFLINE'
  | 'CONSENT_REQUIRED'
  | 'BUDGET_EXCEEDED'
  | 'PROVIDER_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'MALFORMED_OUTPUT'
  | 'NETWORK_ERROR';

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly retryable: boolean;
  readonly providerId: ProviderId;

  constructor(code: ProviderErrorCode, message: string, providerId: ProviderId, retryable = false) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.providerId = providerId;
    this.retryable = retryable;
  }
}

export interface ModelOption {
  id: string;
  label: string;
  providerId: ProviderId;
  requiresNetwork: boolean;
  estimatedCostPerRunUsd: number;
  hostLabel: string;
  description: string;
}

export interface ConsentPreview {
  providerId: ProviderId;
  modelId: string;
  modelLabel: string;
  destinationHost: string;
  payloadBytes: number;
  referenceCount: number;
  regionCount: number;
  confirmedRuleCount: number;
  estimatedMaxCostUsd: number;
  budgetLimitUsd: number;
}

export interface InferenceUsage {
  inputTokensEstimate: number;
  outputTokensEstimate: number;
  estimatedCostUsd: number;
  latencyMs: number;
  attempts: number;
  cached?: boolean;
}

export interface InferenceRequest {
  modelId: string;
  contextPacket: CreativeContextPacket;
  consentGranted: boolean;
  budgetLimitUsd: number;
  timeoutMs?: number;
  maxRetries?: number;
  signal?: AbortSignal;
  onProgress?: (event: AgentStepEvent) => void;
}

export interface InferenceResult {
  providerId: ProviderId;
  modelId: string;
  directions: CreativeDirectionSpec[];
  usage: InferenceUsage;
  offline: boolean;
}

export interface InferenceProvider {
  readonly id: ProviderId;
  readonly requiresNetwork: boolean;
  readonly destinationHost: string;
  estimateConsent(req: {
    modelId: string;
    modelLabel: string;
    contextPacket: CreativeContextPacket;
    budgetLimitUsd: number;
  }): ConsentPreview;
  generateDirections(req: InferenceRequest): Promise<InferenceResult>;
}

export type AgentStepName =
  | 'read-selection'
  | 'measure-context'
  | 'await-consent'
  | 'infer-directions'
  | 'validate-output'
  | 'commit-canvas'
  | 'done'
  | 'cancelled'
  | 'failed';

export interface AgentStepEvent {
  step: AgentStepName;
  message: string;
  progress: number;
  timestamp: number;
}
