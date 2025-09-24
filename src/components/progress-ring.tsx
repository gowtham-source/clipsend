import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

interface ProgressRingProps extends HTMLAttributes<HTMLDivElement> {
  progress: number;
  size?: number;
  strokeWidth?: number;
  status?: "progress" | "completed" | "failed";
}

export function ProgressRing({
  progress,
  size = 40,
  strokeWidth = 6,
  status = "progress",
  className,
  ...props
}: ProgressRingProps) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const normalized = Math.min(Math.max(progress, 0), 1);
  const dashOffset = circumference * (1 - normalized);

  const strokeClass =
    status === "completed"
      ? "stroke-emerald-500"
      : status === "failed"
        ? "stroke-red-500"
        : "stroke-primary";

  return (
    <div
      className={cn("relative inline-flex items-center justify-center", className)}
      style={{ width: size, height: size }}
      {...props}
    >
      <svg className="rotate-[-90deg]" width={size} height={size}>
        <circle
          className="stroke-muted"
          strokeWidth={strokeWidth}
          fill="transparent"
          r={radius}
          cx={size / 2}
          cy={size / 2}
          opacity={0.25}
        />
        <circle
          className={cn("transition-all duration-200 ease-in-out", strokeClass)}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          fill="transparent"
          r={radius}
          cx={size / 2}
          cy={size / 2}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span className="absolute text-xs font-medium">
        {Math.round(normalized * 100)}%
      </span>
    </div>
  );
}
