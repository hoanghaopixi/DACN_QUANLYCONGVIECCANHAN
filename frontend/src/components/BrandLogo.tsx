import React from 'react';

interface BrandLogoProps {
  variant?: 'horizontal' | 'stacked';
  height?: number;
  className?: string;
}

/**
 * Logo thương hiệu SmartTask tự động chuyển đổi đối lập theo Light / Dark mode
 * thông qua CSS `[data-theme='dark']` (không chớp nháy khi đổi theme).
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'horizontal',
  height = variant === 'horizontal' ? 30 : 72,
  className = '',
}) => {
  const lightSrc =
    variant === 'stacked' ? '/brand/logo-stacked-light.png' : '/brand/logo-horizontal-light.png';
  const darkSrc =
    variant === 'stacked' ? '/brand/logo-stacked-dark.png' : '/brand/logo-horizontal-dark.png';

  return (
    <span
      className={`brand-logo-wrap is-${variant} ${className}`.trim()}
      style={{ height }}
    >
      <img
        src={lightSrc}
        alt="SmartTask"
        className={`brand-logo-img brand-logo-light is-${variant}`}
        style={{ height }}
        draggable={false}
      />
      <img
        src={darkSrc}
        alt="SmartTask"
        className={`brand-logo-img brand-logo-dark is-${variant}`}
        style={{ height }}
        draggable={false}
      />
    </span>
  );
};

export default BrandLogo;
