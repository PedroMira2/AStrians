import type { NexusApi } from '../electron/preload.js';

declare global {
  interface Window {
    nexus: NexusApi;
  }
}

export {};
