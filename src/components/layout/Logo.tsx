import { Link } from "@/app/router";
import { cn } from "@/lib/utils";

/** Venus wordmark, matching the legacy header (V✦✧enus). */
export function Logo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link
      to={href}
      className={cn("inline-flex flex-none items-center text-[25px] font-extrabold leading-none tracking-[-0.04em] text-[#3d7bff]", className)}
    >
      <span className="relative inline-block">
        V
        <i className="absolute -left-1.5 -top-1 text-[12px] not-italic leading-none text-[#8ec5ff]" aria-hidden="true">
          ✦
        </i>
        <i className="absolute -right-[3px] -top-1.5 text-[8px] not-italic leading-none text-[#8ec5ff]" aria-hidden="true">
          ✧
        </i>
      </span>
      enus
      <span className="sr-only"> home</span>
    </Link>
  );
}
