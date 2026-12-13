import type { ComponentType } from 'react';
import type { CapabilityPayloadType, ReferenceItem, ReferenceKind } from '../types/relic';

export type CapabilityId =
  | '01-creative-intelligence' | '02-design-playground' | '03-video-intelligence' | '04-content-studio'
  | '05-website-studio' | '06-research' | '07-codebase-explorer' | '08-decisions' | '09-finance' | '10-software-generation';

export interface CapabilitySlashCommand { command: string; label: string; description: string; capabilityId: CapabilityId; }
export interface CapabilityInspectorProps<TPayload = unknown> { item: ReferenceItem; payload: TPayload | null; onUpdatePayload: (next: TPayload) => Promise<void>; }
export interface CapabilitySelectionAction { id: string; label: string; appliesTo: (items: readonly ReferenceItem[]) => boolean; run: (items: readonly ReferenceItem[]) => void | Promise<void>; }
export interface CapabilitySchemaMigration { version: number; description: string; migrate: (payload: unknown) => unknown; }
export type CapabilityTileRenderer = (ctx: CanvasRenderingContext2D, item: ReferenceItem, rect: { x: number; y: number; w: number; h: number; zoom: number }) => boolean;

export interface CapabilityModule<TPayload = unknown> {
  id: CapabilityId; name: string; payloadType: CapabilityPayloadType; itemKinds: readonly ReferenceKind[];
  commands: readonly CapabilitySlashCommand[]; renderCanvasTile?: CapabilityTileRenderer;
  InspectorSection?: ComponentType<CapabilityInspectorProps<TPayload>>;
  selectionActions?: readonly CapabilitySelectionAction[]; migrations: readonly CapabilitySchemaMigration[];
}

export interface LazyCapabilityDescriptor {
  id: CapabilityId; name: string; payloadType: CapabilityPayloadType; itemKinds: readonly ReferenceKind[];
  commands: readonly CapabilitySlashCommand[]; load: () => Promise<CapabilityModule>;
}

/** Lazy capability module registry (0 kB loaded on boot, INV-024). */
export class CapabilityRegistry {
  private readonly descriptors = new Map<CapabilityId, LazyCapabilityDescriptor>();
  private readonly loaded = new Map<CapabilityId, CapabilityModule>();
  private readonly inFlight = new Map<CapabilityId, Promise<CapabilityModule>>();

  registerLazy(d: LazyCapabilityDescriptor): void { this.descriptors.set(d.id, d); }
  registerLoaded(m: CapabilityModule): void {
    this.loaded.set(m.id, m);
    this.descriptors.set(m.id, { id: m.id, name: m.name, payloadType: m.payloadType, itemKinds: m.itemKinds, commands: m.commands, load: async () => m });
  }
  unregister(id: CapabilityId): void { this.descriptors.delete(id); this.loaded.delete(id); this.inFlight.delete(id); }
  listDescriptors(): LazyCapabilityDescriptor[] { return [...this.descriptors.values()]; }
  isLoaded(id: CapabilityId): boolean { return this.loaded.has(id); }
  getLoaded(id: CapabilityId): CapabilityModule | null { return this.loaded.get(id) ?? null; }

  async resolve(id: CapabilityId): Promise<CapabilityModule | null> {
    if (this.loaded.has(id)) return this.loaded.get(id)!;
    if (this.inFlight.has(id)) return this.inFlight.get(id)!;
    const desc = this.descriptors.get(id);
    if (!desc) return null;
    const p = desc.load().then((m) => { this.loaded.set(id, m); this.inFlight.delete(id); return m; });
    this.inFlight.set(id, p);
    return p;
  }

  async resolveByPayloadType(payloadType: CapabilityPayloadType): Promise<CapabilityModule | null> {
    for (const d of this.descriptors.values()) if (d.payloadType === payloadType) return this.resolve(d.id);
    return null;
  }

  getRegisteredCommands(): CapabilitySlashCommand[] { return [...this.descriptors.values()].flatMap((d) => [...d.commands]); }

  findCommand(rawInput: string): CapabilitySlashCommand | null {
    const norm = rawInput.trim().toLowerCase();
    if (!norm.startsWith('/')) return null;
    for (const d of this.descriptors.values()) for (const c of d.commands) if (c.command.toLowerCase() === norm) return c;
    return null;
  }

  getTileRenderer(payloadType?: CapabilityPayloadType): CapabilityTileRenderer | null {
    if (!payloadType) return null;
    for (const m of this.loaded.values()) if (m.payloadType === payloadType && m.renderCanvasTile) return m.renderCanvasTile;
    return null;
  }
}

export const capabilityRegistry = new CapabilityRegistry();
