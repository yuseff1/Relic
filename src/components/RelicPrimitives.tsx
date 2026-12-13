import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';

export interface RelicGlassProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'regular' | 'clear';
  interactive?: boolean;
  tint?: string;
}

/**
 * Lightweight darkroom glass container matching Relic's monochrome `.lg-glass` surface
 * without pulling the 254 kB un-tree-shakeable `glisse` component barrel into the boot chunk (INV-024).
 */
export const Glass = forwardRef<HTMLDivElement, RelicGlassProps>(function Glass(
  { variant = 'regular', interactive = false, tint, className, style, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={className ? `lg-glass ${className}` : 'lg-glass'}
      data-variant={variant}
      data-interactive={interactive ? '' : undefined}
      data-tint={tint ? '' : undefined}
      style={
        tint
          ? ({ ...style, '--lg-tint': tint } as React.CSSProperties)
          : style
      }
      {...props}
    />
  );
});

export interface RelicButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'glass' | 'filled' | 'plain';
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
  loading?: boolean;
  destructive?: boolean;
  tint?: string;
}

/**
 * Lightweight monochrome button matching Relic's `.lg-button` visual grammar (16.9:1 filled CTA
 * and crisp glass pill) with zero external bundle overhead (INV-024).
 */
export const Button = forwardRef<HTMLButtonElement, RelicButtonProps>(function Button(
  {
    variant = 'glass',
    size = 'md',
    icon,
    loading = false,
    destructive = false,
    tint,
    children,
    className,
    style,
    type = 'button',
    disabled,
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={className ? `lg-glass lg-button ${className}` : 'lg-glass lg-button'}
      data-variant={variant}
      data-size={size}
      data-destructive={destructive ? '' : undefined}
      data-loading={loading ? '' : undefined}
      style={
        tint
          ? ({ ...style, '--lg-tint': tint } as React.CSSProperties)
          : style
      }
      {...props}
    >
      {icon ? <span className="inline-flex shrink-0 items-center">{icon}</span> : null}
      {children}
    </button>
  );
});
