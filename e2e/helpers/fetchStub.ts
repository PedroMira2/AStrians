import type { MockHttpServersHandle } from './httpServers.js';

export const FETCH_STUB_MARKER = Symbol.for('nexus.e2e.fetchStub');
export const BASELINE_FETCH_REF = Symbol.for('nexus.e2e.baselineFetch');
const FETCH_STACK_KEY = Symbol.for('nexus.e2e.fetchLayerStack');

interface FetchLayer {
  wrapper: typeof fetch;
  previous: typeof fetch;
  active: boolean;
}

function getFetchLayerStack(): FetchLayer[] {
  const g = globalThis as Record<symbol, unknown>;
  if (!Array.isArray(g[FETCH_STACK_KEY])) {
    g[FETCH_STACK_KEY] = [];
  }
  return g[FETCH_STACK_KEY] as FetchLayer[];
}

export function pushFetchLayer(wrapper: typeof fetch): void {
  const stack = getFetchLayerStack();
  const previous = globalThis.fetch;
  stack.push({ wrapper, previous, active: true });
  globalThis.fetch = wrapper;
}

export function popFetchLayer(wrapper: typeof fetch): void {
  const stack = getFetchLayerStack();
  const layer = stack.find((entry) => entry.wrapper === wrapper && entry.active);
  if (!layer) return;
  layer.active = false;

  const top = stack[stack.length - 1];
  if (!top || globalThis.fetch !== top.wrapper) {
    return;
  }

  let restoreTo: typeof fetch | null = null;
  while (stack.length > 0 && !stack[stack.length - 1]!.active) {
    const popped = stack.pop()!;
    restoreTo = popped.previous;
  }
  if (stack.length > 0) {
    globalThis.fetch = stack[stack.length - 1]!.wrapper;
  } else if (restoreTo) {
    globalThis.fetch = restoreTo;
  }
}

type RequestInitWithDuplex = RequestInit & { duplex?: 'half' };

function buildForwardedInit(
  input: Parameters<typeof fetch>[0],
  init: RequestInit | undefined
): RequestInit | undefined {
  if (typeof input === 'string' || input instanceof URL) {
    return init;
  }
  const body = init?.body !== undefined ? init.body : input.body;
  const forwarded: RequestInitWithDuplex = {
    method: init?.method ?? input.method,
    headers: init?.headers ?? input.headers,
    signal: init?.signal !== undefined ? init.signal : input.signal,
    redirect: init?.redirect ?? input.redirect,
    integrity: init?.integrity ?? input.integrity,
    credentials: init?.credentials ?? input.credentials,
    mode: init?.mode ?? (input.mode === 'navigate' ? undefined : input.mode),
    referrer: init?.referrer ?? input.referrer,
    referrerPolicy: init?.referrerPolicy ?? input.referrerPolicy,
    keepalive: init?.keepalive ?? input.keepalive,
  };
  if (body !== null && body !== undefined) {
    forwarded.body = body;
    forwarded.duplex = 'half';
  }
  return forwarded;
}

export interface FetchRouteMatch {
  match: (url: URL, init?: RequestInit) => boolean;
  handler: (url: URL, init: RequestInit | undefined, realFetch: typeof fetch) => Promise<Response> | Response;
}

export interface FetchStubHandle {
  calls: Array<{ url: string; method: string; routedTo: string }>;
  restore(): void;
}

type MarkedFetch = typeof fetch & {
  [FETCH_STUB_MARKER]?: boolean;
  [BASELINE_FETCH_REF]?: typeof fetch;
};

function resolveBaselineFetch(current: typeof fetch): typeof fetch {
  const marked = current as MarkedFetch;
  return marked[BASELINE_FETCH_REF] ?? current;
}

function isLoopbackHost(hostname: string): boolean {
  const clean = hostname.toLowerCase();
  return clean === '127.0.0.1' || clean === 'localhost' || clean === '::1' || clean === '[::1]';
}

export function installSelectiveFetchStub(options: {
  servers: MockHttpServersHandle;
  extraRoutes?: FetchRouteMatch[];
  blockUnmatchedExternal?: boolean;
  loopbackPortOverrides?: Record<number, number>;
}): FetchStubHandle {
  const previousFetch = globalThis.fetch;
  const realFetch = resolveBaselineFetch(previousFetch).bind(globalThis);
  const calls: Array<{ url: string; method: string; routedTo: string }> = [];
  const blockUnmatched = options.blockUnmatchedExternal ?? true;

  const stubbedFetch: MarkedFetch = Object.assign(
    async (...args: Parameters<typeof fetch>): Promise<Response> => {
      const [input, init] = args;
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const parsed = new URL(rawUrl);
      const method = (init?.method ?? (typeof input === 'object' && !(input instanceof URL) ? input.method : 'GET')).toUpperCase();
      const forwardedInit = buildForwardedInit(input, init);

      if (options.extraRoutes) {
        for (const route of options.extraRoutes) {
          if (route.match(parsed, forwardedInit)) {
            calls.push({ url: parsed.toString(), method, routedTo: 'extra-route' });
            return route.handler(parsed, forwardedInit, realFetch);
          }
        }
      }

      if (isLoopbackHost(parsed.hostname)) {
        const portNum = parsed.port ? Number(parsed.port) : 0;
        const overridePort = portNum > 0 ? options.loopbackPortOverrides?.[portNum] : undefined;
        if (overridePort !== undefined) {
          parsed.port = String(overridePort);
        }
        const target = parsed.toString();
        calls.push({ url: rawUrl, method, routedTo: `loopback:${target}` });
        return realFetch(target, forwardedInit);
      }

      if (parsed.hostname === 'generativelanguage.googleapis.com') {
        const origin = new URL(options.servers.geminiBaseUrl);
        parsed.protocol = origin.protocol;
        parsed.host = origin.host;
        const target = parsed.toString();
        calls.push({ url: rawUrl, method, routedTo: target });
        return realFetch(target, forwardedInit);
      }

      if (parsed.hostname === 'discord.com' && parsed.pathname.startsWith('/api/webhooks/')) {
        const origin = new URL(options.servers.discordWebhookUrl);
        parsed.protocol = origin.protocol;
        parsed.host = origin.host;
        const target = parsed.toString();
        calls.push({ url: rawUrl, method, routedTo: target });
        return realFetch(target, forwardedInit);
      }

      if (parsed.hostname === 'github.com' || parsed.hostname === 'objects.githubusercontent.com') {
        const origin = new URL(options.servers.binaryBaseUrl);
        parsed.protocol = origin.protocol;
        parsed.host = origin.host;
        const target = parsed.toString();
        calls.push({ url: rawUrl, method, routedTo: target });
        return realFetch(target, forwardedInit);
      }

      if (parsed.hostname === '1.1.1.1' && parsed.pathname === '/cdn-cgi/trace') {
        calls.push({ url: rawUrl, method, routedTo: 'stub:cloudflare-trace' });
        return new Response('fl=e2e\nh=1.1.1.1\nip=127.0.0.1\n', {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        });
      }

      if (parsed.hostname === 'example.com' || parsed.hostname.endsWith('.example')) {
        calls.push({ url: rawUrl, method, routedTo: 'stub:example' });
        return new Response('ok', {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        });
      }

      if (blockUnmatched) {
        throw new Error(`[E2E Offline Guard] Blocked unstubbed external fetch to ${parsed.toString()}`);
      }

      calls.push({ url: rawUrl, method, routedTo: 'passthrough-unblocked' });
      return realFetch(input, init);
    },
    {
      [FETCH_STUB_MARKER]: true,
      [BASELINE_FETCH_REF]: realFetch,
    }
  );
  pushFetchLayer(stubbedFetch);

  let restored = false;
  return {
    calls,
    restore() {
      if (restored) return;
      restored = true;
      popFetchLayer(stubbedFetch);
    },
  };
}
