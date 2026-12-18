export function Fallback3D({ message, title = "3D view unavailable" }: { message: string; title?: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_bottom,#1d2433,#0a0c10_70%)]">
      <div className="max-w-sm px-6 text-center">
        <div className="mx-auto mb-5 h-40 w-14 rounded-t-[40%] border border-brand/40 bg-gradient-to-b from-[#2a3b4d] to-[#0f141b]" />
        <p className="display text-lg">{title}</p>
        <p className="mt-2 text-sm text-mist">{message} Everything else in VenusHQ — creating and joining meetings — still works.</p>
        {message.includes("graphics memory") && <button className="btn-ghost mt-4" onClick={() => window.location.reload()}>Reload 3D view</button>}
      </div>
    </div>
  );
}
