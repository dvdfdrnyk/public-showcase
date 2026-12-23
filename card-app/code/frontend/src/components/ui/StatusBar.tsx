import { Signal, Wifi, BatteryFull } from "lucide-react";
import { useNow } from "@/lib/useNow";
import { useSimStream } from "@/lib/SimStreamContext";
import { SAMPLE_DATA } from "@/lib/appMode";

interface StatusBarProps {
  // Override the displayed time. Omit to render the live wall-clock (now with
  // the calendar day, e.g. "Jun 4 · 7:16") which re-renders every minute — or,
  // while a sim is running, the fast-forwarding simulated date.
  time?: string;
  light?: boolean;
}

function formatClock(d: Date): string {
  const h = d.getHours() % 12 || 12;
  const m = d.getMinutes().toString().padStart(2, "0");
  return `${h}:${m}`;
}

// Wall clock with the calendar day prepended — "Jun 4 · 7:16".
function formatClockWithDay(d: Date): string {
  const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(d);
  return `${date} · ${formatClock(d)}`;
}

// While a sim runs, the status bar fast-forwards to the simulated date so the
// time-acceleration is visible (e.g. "Mon Jun 22"). Date-only — the sim advances
// in whole days, so a wall-clock time would be misleading. Stamp at 13:30Z (the
// chart's market-open instant) so the date-only simDate lands on the right day.
function formatSimDate(simDate: string): string {
  const d = new Date(`${simDate}T13:30:00.000Z`);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);
}

export function StatusBar({ time, light = false }: StatusBarProps) {
  const now = useNow();
  const sim = useSimStream();
  const simDate = sim.active ? sim.latestVerdict?.simDate ?? null : null;
  const display = time ?? (simDate ? formatSimDate(simDate) : formatClockWithDay(now));
  const textColor = light ? "text-foreground" : "text-foreground";

  return (
    <>
      <div className={`flex items-center justify-between px-6 py-3 ${textColor}`}>
        <span className="text-sm font-semibold tabular-nums">{display}</span>
        <div className="flex items-center gap-1.5">
          <Signal size={15} strokeWidth={2} />
          <Wifi size={15} strokeWidth={2} />
          <BatteryFull size={20} strokeWidth={1.5} />
        </div>
      </div>
      {/* Archived-copy notice, on every screen (each page renders StatusBar),
          with a pointer to the demo controls. */}
      <p className="px-6 pb-2 -mt-1 text-center font-ui text-[9px] uppercase tracking-[0.14em] text-stone/85">
        Archived portfolio copy · {SAMPLE_DATA ? "sample data" : "local demo stack"} · not a
        real product or offer
        <span className="block mt-0.5">Demo controls: Settings → Developer</span>
      </p>
    </>
  );
}
