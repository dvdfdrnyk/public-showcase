import { theme } from '../ui/theme';

/**
 * Portfolio copy notice, shown on every screen: this dashboard runs on a local
 * demo stack with sample companies, and Plaid is a local stand-in.
 */
export function CopyNotice() {
  return (
    <div
      role="note"
      style={{
        padding: '6px 24px',
        textAlign: 'center',
        fontFamily: theme.ui,
        fontSize: 11,
        letterSpacing: '0.08em',
        color: theme.color.textMuted,
        background: theme.color.bg,
        borderBottom: `1px solid ${theme.color.border}`,
      }}
    >
      Archived portfolio copy · local demo stack with sample companies · Plaid is a local stand-in,
      so nothing leaves this machine
    </div>
  );
}
