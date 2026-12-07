import { EventEmitter } from 'node:events';
import type { NexusEventMap } from '@nexus/contracts';

/**
 * Barramento de eventos interno tipado para desacoplar núcleo e módulos.
 */
export class CoreEventBus {
  private readonly emitter = new EventEmitter();

  public emit<K extends keyof NexusEventMap>(event: K, payload: NexusEventMap[K]): void {
    this.emitter.emit(event, payload);
  }

  public on<K extends keyof NexusEventMap>(
    event: K,
    listener: (payload: NexusEventMap[K]) => void
  ): () => void {
    this.emitter.on(event, listener);
    return () => this.emitter.off(event, listener);
  }
}
