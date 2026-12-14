import { useEffect, useState } from 'react';

export interface TokenColors {
  accent: string;
  success: string;
  danger: string;
  muted: string;
  border: string;
  text: string;
}

const FALLBACK: TokenColors = {
  accent: '#b23b0b',
  success: '#14732f',
  danger: '#b91c1c',
  muted: '#6e6d68',
  border: 'rgba(20,20,19,0.2)',
  text: '#141413',
};

function readTokens(): TokenColors {
  if (typeof document === 'undefined') return FALLBACK;
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  const stripAlpha = (color: string): string => {
    const match = color.match(/^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,[^)]+\)$/i);
    return match ? `rgb(${match[1]}, ${match[2]}, ${match[3]})` : color;
  };
  return {
    accent: read('--nx-accent-fg', FALLBACK.accent),
    success: read('--nx-success', FALLBACK.success),
    danger: read('--nx-danger', FALLBACK.danger),
    muted: read('--nx-text-muted', FALLBACK.muted),
    border: stripAlpha(read('--nx-border-strong', FALLBACK.border)),
    text: read('--nx-text-primary', FALLBACK.text),
  };
}

export function useTokenColors(): TokenColors {
  const [colors, setColors] = useState<TokenColors>(readTokens);

  useEffect(() => {
    const observer = new MutationObserver(() => setColors(readTokens()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return colors;
}
