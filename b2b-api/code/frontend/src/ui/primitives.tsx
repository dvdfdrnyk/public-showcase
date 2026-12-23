import type { CSSProperties, ReactNode } from 'react';
import { theme } from './theme';

/**
 * Styled primitives for the Standard developer dashboard, on the 23 STREET app
 * surface. The `.standard-*` classes (src/design-system/app.css) carry the
 * canonical look + hover/active behaviour — transparent square CTAs that invert
 * to Ivory, Charcoal cards with a 1px Ash border, Stone pill badges. These thin
 * wrappers add dense-console sizing and the two sanctioned state colors.
 */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';

export function Button({
  children,
  onClick,
  variant = 'primary',
  disabled,
  title,
  size = 'sm',
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  title?: string;
  size?: 'sm' | 'md';
}) {
  // Map onto the canonical button classes. Danger/Success layer a sole-use state
  // color over the secondary (Charcoal/Ash) base — never a filled hue block.
  const classByVariant: Record<ButtonVariant, string> = {
    primary: 'standard-button-primary',
    secondary: 'standard-button-secondary',
    ghost: 'standard-button-ghost',
    danger: 'standard-button-secondary',
    success: 'standard-button-secondary',
  };
  const className = classByVariant[variant];

  // Dense-console sizing: the mobile CTA padding (12/24) is too chunky for a
  // dashboard, so `sm` (default) tightens it while keeping the brand rules.
  const sizeStyle: CSSProperties =
    size === 'sm' ? { padding: '7px 14px', fontSize: 12, letterSpacing: '0.12em' } : {};

  const stateStyle: CSSProperties =
    variant === 'danger'
      ? { color: theme.color.error, borderColor: 'rgba(248, 113, 113, 0.45)' }
      : variant === 'success'
        ? { color: theme.color.positive, borderColor: 'rgba(95, 182, 130, 0.45)' }
        : {};

  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{
        ...sizeStyle,
        ...stateStyle,
        opacity: disabled ? 0.5 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {children}
    </button>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  // .standard-card = Charcoal bg + 1px Ash border + 4px radius + 20px gutter.
  // Vertical padding is per-call-site; default to a comfortable 16px.
  return (
    <div className="standard-card" style={{ paddingTop: 16, paddingBottom: 16, ...style }}>
      {children}
    </div>
  );
}

export function Badge({
  children,
  tone = 'muted',
}: {
  children: ReactNode;
  tone?: 'muted' | 'success' | 'warn' | 'danger';
}) {
  // .standard-badge = transparent pill, Silver@40% hairline, Stone Inter text.
  // Sanctioned states recolor text + border; 'warn' stays Stone (no amber in the palette).
  const stateStyle: CSSProperties =
    tone === 'success'
      ? { color: theme.color.positive, borderColor: 'rgba(95, 182, 130, 0.5)' }
      : tone === 'danger'
        ? { color: theme.color.error, borderColor: 'rgba(248, 113, 113, 0.5)' }
        : {};
  return (
    <span
      className="standard-badge"
      style={{ textTransform: 'uppercase', letterSpacing: '0.08em', ...stateStyle }}
    >
      {children}
    </span>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  // Monospace is scoped to raw key/id strings (see theme.mono rationale).
  return <code style={{ fontFamily: theme.mono, fontSize: 13, color: theme.color.text }}>{children}</code>;
}
