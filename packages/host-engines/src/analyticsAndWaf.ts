import type { Request, Response, NextFunction } from 'express';
import type { WafMetrics } from '@nexus/contracts';

export class AnalyticsAndWaf {
  private requests: WafMetrics['recentRequests'] = [];
  private ipHits = new Map<string, { count: number; resetTime: number }>();
  private readonly rateLimitMax = 120;
  private readonly rateLimitWindowMs = 60_000;
  private totalRequests = 0;
  private totalErrors = 0;
  private statusCounts: Record<'2xx' | '3xx' | '4xx' | '5xx', number> = {
    '2xx': 0,
    '3xx': 0,
    '4xx': 0,
    '5xx': 0,
  };
  private topEndpoints = new Map<string, number>();

  public middleware() {
    return (req: Request, res: Response, next: NextFunction) => {
      const start = Date.now();
      const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
      const now = Date.now();

      let ipData = this.ipHits.get(ip);
      if (!ipData || now > ipData.resetTime) {
        ipData = { count: 1, resetTime: now + this.rateLimitWindowMs };
        this.ipHits.set(ip, ipData);
        if (this.ipHits.size > 1000) {
          for (const [k, v] of this.ipHits.entries()) {
            if (now > v.resetTime) this.ipHits.delete(k);
          }
        }
      } else {
        ipData.count++;
      }

      if (ipData.count > this.rateLimitMax) {
        res.setHeader('Retry-After', '60');
        res.status(429).json({
          error: 'Rate limit excedido pelo WAF (120 req/min).',
        });
        return;
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
      res.removeHeader('X-Powered-By');

      res.on('finish', () => {
        const durationMs = Date.now() - start;
        const status = res.statusCode;
        this.totalRequests++;

        if (status >= 500) {
          this.statusCounts['5xx']++;
          this.totalErrors++;
        } else if (status >= 400) {
          this.statusCounts['4xx']++;
          this.totalErrors++;
        } else if (status >= 300) {
          this.statusCounts['3xx']++;
        } else {
          this.statusCounts['2xx']++;
        }

        const route = req.path || '/';
        this.topEndpoints.set(route, (this.topEndpoints.get(route) ?? 0) + 1);
        this.requests.push({
          time: new Date().toLocaleTimeString(),
          method: req.method,
          path: route,
          status,
          durationMs,
          ip,
        });
        if (this.requests.length > 500) this.requests.shift();
      });

      next();
    };
  }

  public getMetrics(): WafMetrics {
    const topEndpoints = Array.from(this.topEndpoints.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([p, count]) => ({ path: p, count }));

    const recent = this.requests.slice(-50);
    const avgLatencyMs = recent.length
      ? Math.round(recent.reduce((acc, r) => acc + r.durationMs, 0) / recent.length)
      : 0;

    const errorRatePercent = this.totalRequests
      ? Number(((this.totalErrors / this.totalRequests) * 100).toFixed(1))
      : 0;

    return {
      totalRequests: this.totalRequests,
      totalErrors: this.totalErrors,
      errorRatePercent,
      avgLatencyMs,
      statusCounts: { ...this.statusCounts },
      topEndpoints,
      recentRequests: this.requests.slice(-20).reverse(),
    };
  }
}
