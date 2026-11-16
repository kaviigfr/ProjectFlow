
"use client";

import { useEffect, useState } from "react";

export function TopbarClock() {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const updateClock = () => setNow(new Date());

    updateClock();

    const interval = window.setInterval(updateClock, 30_000);

    return () => window.clearInterval(interval);
  }, []);

  const date = now
    ? new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        day: "numeric",
        month: "short",
      }).format(now)
    : "—";

  const time = now
    ? new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(now)
    : "--:--";

  return (
    <div className="topbar-clock" aria-label="Current local date and time">
      <span className="topbar-clock-date">{date}</span>
      <span className="topbar-clock-divider" aria-hidden="true" />
      <time className="topbar-clock-time" suppressHydrationWarning>
        {time}
      </time>
    </div>
  );
}
