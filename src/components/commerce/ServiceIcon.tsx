import { cn } from "@/lib/utils";

const sizes = {
  sm: "size-9 rounded-xl text-lg",
  md: "size-11 rounded-2xl text-[22px]",
  lg: "size-14 rounded-2xl text-[28px]",
} as const;

/** The catalogue's icon (an emoji chosen by Venus) on a quiet tile. Decorative only. */
export function ServiceIcon({ icon, size = "md", className }: { icon: string; size?: keyof typeof sizes; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("grid shrink-0 place-items-center border border-line bg-card leading-none", sizes[size], className)}>
      {icon.trim() || "✦"}
    </span>
  );
}
