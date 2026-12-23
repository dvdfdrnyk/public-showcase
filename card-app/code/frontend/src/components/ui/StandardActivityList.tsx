import type { ReactNode } from "react";

export type ActivityGroupEmphasis = "high" | "low";

export type ActivityGroup = {
  id: string;
  label: string;
  emphasis?: ActivityGroupEmphasis;
  children: ReactNode;
};

type StandardActivityListProps = {
  groups: ActivityGroup[];
  empty?: ReactNode;
};

export function StandardActivityList({ groups, empty }: StandardActivityListProps) {
  const visibleGroups = groups.filter(g => g.children !== null && g.children !== undefined && g.children !== false);

  if (visibleGroups.length === 0) {
    return empty ? <div className="standard-card p-6 text-center text-sm text-stone">{empty}</div> : null;
  }

  return (
    <div className="standard-card p-0 overflow-hidden">
      {visibleGroups.map(group => {
        const headerBg = group.emphasis === "high" ? "bg-charcoal/40" : "bg-charcoal/20";
        return (
          <div key={group.id}>
            <div className={`px-4 pt-3 pb-2 ${headerBg} border-b border-border`}>
              <p className="standard-label-sm">{group.label}</p>
            </div>
            {group.children}
          </div>
        );
      })}
    </div>
  );
}

export default StandardActivityList;
