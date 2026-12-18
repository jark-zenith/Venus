export function VenusMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="14" fill="#0d1320" stroke="#232c3d" />
      <path d="M14 16h9l9 24 9-24h9L36 50h-8z" fill="var(--vhq-blue)" />
      <path d="M41 16h9l-3.2 8.6h-9z" fill="var(--vhq-red)" />
    </svg>
  );
}
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <VenusMark />
      <span className="leading-none">
        <span className="display block text-[15px] font-semibold tracking-[0.18em]">VENUS<span className="text-[var(--hq-brand)]">HQ</span></span>
        <span className="block whitespace-nowrap text-[9px] uppercase tracking-[0.26em] text-[var(--hq-mist)]">Venus Digital Solutions</span>
      </span>
    </span>
  );
}
