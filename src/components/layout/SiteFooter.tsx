import { Link } from "@/app/router";
import { Container } from "../ui/layout";
import { Logo } from "./Logo";

const COLUMNS: ReadonlyArray<{ title: string; links: ReadonlyArray<[string, string]> }> = [
  {
    title: "Shop",
    links: [
      ["Services", "/services"],
      ["Compare packages", "/services/compare"],
      ["Shop", "/shop"],
      ["Movie Shop", "/movie-shop"],
      ["Request basket", "/cart"],
    ],
  },
  {
    title: "Company",
    links: [
      ["About us", "/pages/about"],
      ["Leadership", "/pages/leadership"],
      ["Careers", "/pages/careers"],
      ["Trust, safety & security", "/pages/trust-and-safety"],
      ["Contact us", "/pages/contact"],
    ],
  },
  {
    title: "Account",
    links: [
      ["Log in", "/login"],
      ["Create an account", "/signup"],
      ["My workspace", "/workspace"],
      ["Help & support", "/pages/help"],
    ],
  },
  {
    title: "Legal",
    links: [
      ["Terms", "/legal/terms"],
      ["Privacy", "/legal/privacy"],
      ["Cookies", "/legal/cookies"],
      ["Refunds", "/legal/refunds"],
      ["Acceptable use", "/legal/acceptable-use"],
      ["Freelancer status", "/legal/freelancer-agreement"],
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="no-print mt-20 border-t border-line bg-card">
      <Container className="py-12">
        <div className="grid gap-10 md:grid-cols-[1.2fr_repeat(4,1fr)]">
          <div>
            <Logo />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-mut">
              Digital services from Kenya: websites, apps, commerce, design, automation, marketing and IT support.
            </p>
          </div>
          {COLUMNS.map((column) => (
            <section key={column.title} aria-labelledby={`footer-${column.title}`}>
              <h2 id={`footer-${column.title}`} className="text-xs font-bold uppercase tracking-[0.14em] text-ink">
                {column.title}
              </h2>
              <ul className="mt-4 grid gap-2.5">
                {column.links.map(([label, to]) => (
                  <li key={to}>
                    <Link to={to} className="inline-flex min-h-11 items-center text-sm text-mut hover:text-ink">
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="mt-10 flex flex-wrap items-center gap-5 border-t border-line pt-6" aria-label="Social media">
          <a href="https://www.tiktok.com/@teravex.ai" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold text-mut transition-colors hover:text-ink">
            TikTok
          </a>
          <a href="https://www.youtube.com/channel/UCWXUGP_lL96vNT7MYmG-OjA" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold text-mut transition-colors hover:text-ink">
            YouTube
          </a>
          <a href="https://www.instagram.com/venus_digitalsolutions/" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold text-mut transition-colors hover:text-ink">
            Instagram
          </a>
        </div>
        <p className="mt-6 border-t border-line pt-6 text-xs text-mut">
          © 2027 Venus Digital Solutions · Operated by an individual sole proprietor
        </p>
      </Container>
    </footer>
  );
}
