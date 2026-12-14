import React from 'react';

interface NexusBrandMarkProps {
  size?: number;
  className?: string;
}

/**
 * Custom architectural vector emblem inspired by the AStrians Nexus anodized
 * squircle & Solstice Vermilion N monogram, paired with an orbital zenith node.
 */
export const NexusBrandMark: React.FC<NexusBrandMarkProps> = ({ size = 32, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <rect
      x="1.5"
      y="1.5"
      width="37"
      height="37"
      rx="10.5"
      fill="var(--nx-terminal-bg)"
      stroke="var(--nx-border-strong)"
      strokeWidth="1.2"
    />
    <circle
      cx="20"
      cy="20"
      r="13.5"
      stroke="var(--nx-accent-fg)"
      strokeOpacity="0.24"
      strokeWidth="1"
      strokeDasharray="2.5 3.5"
    />
    <path
      d="M12.5 28V12.2L27.5 27.8V12"
      stroke="var(--nx-accent-fg)"
      strokeWidth="3.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="27.5" cy="12" r="2.2" fill="var(--nx-accent)" />
  </svg>
);
