import React from 'react';
import { SPRING_SNAPPY, useSpringValue } from '../../lib/motion.js';

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  formatter?: (val: number) => string;
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  formatter,
}) => {
  const animated = useSpringValue(Number.isFinite(value) ? value : 0, SPRING_SNAPPY);
  const formatted = formatter
    ? formatter(animated)
    : decimals > 0
      ? animated.toFixed(decimals)
      : String(Math.round(animated));
  return <span className="tabular-nums">{`${prefix}${formatted}${suffix}`}</span>;
};
