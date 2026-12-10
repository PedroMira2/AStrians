import React from 'react';

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`rounded nx-subtle animate-pulse ${className}`} />
);

export const SkeletonRows: React.FC<{ rows?: number; label?: string; className?: string }> = ({
  rows = 4,
  label = 'A carregar dados',
  className = '',
}) => (
  <div role="status" aria-label={label} className={`space-y-2 ${className}`}>
    {Array.from({ length: rows }).map((_, index) => (
      <div key={index} className="h-11 rounded-md nx-subtle animate-pulse" />
    ))}
  </div>
);
