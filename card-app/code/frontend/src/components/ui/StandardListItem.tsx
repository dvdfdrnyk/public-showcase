import type { ReactNode } from "react";

type StandardListItemProps = {
  leading: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailingPrimary?: ReactNode;
  trailingSecondary?: ReactNode;
  alignTop?: boolean;
};

export function StandardListItem({
  leading,
  title,
  subtitle,
  trailingPrimary,
  trailingSecondary,
  alignTop = false,
}: StandardListItemProps) {
  return (
    <div className="standard-list-item">
      <div className={`flex ${alignTop ? "items-start" : "items-center"} gap-3 min-w-0`}>
        <div className="flex-shrink-0">{leading}</div>
        <div className="min-w-0">
          <p className="text-sm font-medium truncate">{title}</p>
          {subtitle && (
            <p className={`text-xs text-stone ${alignTop ? "mt-0.5" : ""}`}>{subtitle}</p>
          )}
        </div>
      </div>
      {(trailingPrimary || trailingSecondary) && (
        <div className="text-right ml-4 flex-shrink-0">
          {trailingPrimary && <div>{trailingPrimary}</div>}
          {trailingSecondary && <div className="mt-1">{trailingSecondary}</div>}
        </div>
      )}
    </div>
  );
}

export default StandardListItem;
