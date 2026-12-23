import { readableTextColor } from '@/lib/color';

interface AvatarProps {
  name: string;
  avatarUrl?: string;
  tagColor?: string;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_PX: Record<string, number> = {
  sm: 24,
  md: 32,
  lg: 48,
};

const FONT_SIZE: Record<string, string> = {
  sm: '9px',
  md: '11px',
  lg: '16px',
};

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length === 0 || words[0] === '') return '?';
  const first = words[0].charAt(0).toUpperCase();
  if (words.length === 1) return first;
  const last = words[words.length - 1].charAt(0).toUpperCase();
  return first + last;
}

export default function Avatar({
  name,
  avatarUrl,
  tagColor,
  size = 'md',
}: AvatarProps) {
  const px = SIZE_PX[size] ?? SIZE_PX.md;
  const fontSize = FONT_SIZE[size] ?? FONT_SIZE.md;

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        width={px}
        height={px}
        className="rounded-full object-cover flex-shrink-0"
        style={{
          width: px,
          height: px,
          border: tagColor ? `2px solid ${tagColor}` : undefined,
        }}
      />
    );
  }

  const initials = getInitials(name);
  const bg = tagColor ?? '#6b7280';

  return (
    <div
      className="rounded-full flex items-center justify-center flex-shrink-0 font-medium"
      style={{
        width: px,
        height: px,
        backgroundColor: bg,
        // Dark or light initials, whichever contrasts more with the fill
        // (v2.0.10 row 2b; white on amber was about 2.1:1).
        color: readableTextColor(bg),
        fontSize,
        lineHeight: 1,
      }}
      title={name}
      aria-label={name}
    >
      {initials}
    </div>
  );
}
