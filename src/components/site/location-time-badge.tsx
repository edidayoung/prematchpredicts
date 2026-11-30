/**
 * LocationTimeBadge Component
 * 
 * Displays current time in WAT (West Africa Time)
 * Updates time automatically every second
 */

import { Clock } from "lucide-react";
import { useState, useEffect } from "react";

export function LocationTimeBadge() {
  const [dateTime, setDateTime] = useState<{ full: string; short: string }>({ full: "", short: "" });

  // Update time every second
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      
      const full = now.toLocaleString('en-US', {
        timeZone: 'Africa/Lagos',
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      });

      const short = now.toLocaleString('en-US', {
        timeZone: 'Africa/Lagos',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
      
      setDateTime({ full, short });
    };

    updateTime(); // Initial call
    const interval = setInterval(updateTime, 1000); // Update every second

    return () => clearInterval(interval);
  }, []);

  if (!dateTime.full) {
    return (
      <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card/50 backdrop-blur-sm">
        <Clock className="h-3.5 w-3.5 animate-pulse text-primary" />
        <span className="text-xs font-medium text-muted-foreground">Loading...</span>
      </div>
    );
  }

  return (
    <>
      {/* Mobile: Short format */}
      <div className="flex lg:hidden items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-card/50 backdrop-blur-sm shadow-sm">
        <Clock className="h-3.5 w-3.5 text-primary flex-shrink-0" />
        <span className="text-[11px] font-medium text-foreground whitespace-nowrap">
          {dateTime.short} WAT
        </span>
      </div>

      {/* Desktop: Full format */}
      <div className="hidden lg:flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card/50 backdrop-blur-sm shadow-sm">
        <Clock className="h-4 w-4 text-primary flex-shrink-0" />
        <span className="text-sm font-medium text-foreground whitespace-nowrap">
          {dateTime.full} WAT
        </span>
      </div>
    </>
  );
}
