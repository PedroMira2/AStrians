import { Notification } from 'electron';
import type { NexusDatabase } from '@nexus/database';
import type { CoreEventBus } from './eventBus.js';

/**
 * Serviço unificado de notificações (Desktop nativo + Discord Webhook opcional).
 */
export class NotificationService {
  constructor(
    private readonly db: NexusDatabase,
    private readonly bus: CoreEventBus
  ) {}

  public async notify(
    title: string,
    body: string,
    severity: 'info' | 'success' | 'warning' | 'error' = 'info'
  ): Promise<void> {
    this.bus.emit('notification:toast', { title, body, severity });

    const settings = this.db.getSettings();
    if (!settings.notificationsEnabled) return;

    try {
      if (Notification.isSupported()) {
        new Notification({ title, body }).show();
      }
    } catch {
      // ignore headless environments
    }

    if (settings.discordWebhook && settings.discordWebhook.startsWith('https://discord.com/api/webhooks/')) {
      try {
        await fetch(settings.discordWebhook, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: `**[AStrians Nexus — ${title}]**\n${body}` }),
          signal: AbortSignal.timeout(5000),
        });
      } catch {
        // non-blocking webhook failure
      }
    }
  }
}
