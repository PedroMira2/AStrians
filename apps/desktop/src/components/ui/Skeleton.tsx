import React from 'react';

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`rounded-[var(--nx-radius-sm)] nx-shimmer ${className}`} />
);

export const SkeletonRows: React.FC<{ rows?: number; label?: string; className?: string }> = ({
  rows = 4,
  label = 'A carregar dados',
  className = '',
}) => (
  <div role="status" aria-label={label} className={`space-y-2.5 ${className}`}>
    {Array.from({ length: rows }).map((_, index) => (
      <div key={index} className="h-12 rounded-[var(--nx-radius-md)] nx-shimmer" />
    ))}
  </div>
);
