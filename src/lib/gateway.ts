export function getGatewayBaseUrl(): string {
  const configured = import.meta.env.VITE_GATEWAY_URL?.trim();
  if (!configured) return '';
  return configured.replace(/\/+$/, '');
}

export function getGatewayHttpUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getGatewayBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function getGatewayWsUrl(): string {
  const base = getGatewayBaseUrl();
  if (base) {
    if (/^https:\/\//i.test(base)) {
      return `${base.replace(/^https:\/\//i, 'wss://')}/ws`;
    }
    if (/^http:\/\//i.test(base)) {
      return `${base.replace(/^http:\/\//i, 'ws://')}/ws`;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${base.replace(/^\/+/, '')}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}
