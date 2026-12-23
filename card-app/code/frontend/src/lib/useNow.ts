import { useEffect, useState } from "react";

// Reactive wall-clock — returns the current Date and re-renders the consumer
// every minute, aligned to the actual wall-clock minute boundary so the
// displayed value flips exactly when the minute rolls over (instead of
// drifting by however many ms after mount).
//
// Used by StatusBar (live time display) and Dashboard (time-of-day greeting).
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const msToNextMinute = 60_000 - (Date.now() % 60_000);
    let interval: ReturnType<typeof setInterval> | undefined;
    const initial = setTimeout(() => {
      setNow(new Date());
      interval = setInterval(() => setNow(new Date()), 60_000);
    }, msToNextMinute);

    return () => {
      clearTimeout(initial);
      if (interval) clearInterval(interval);
    };
  }, []);

  return now;
}
