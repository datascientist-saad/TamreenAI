import Link from "next/link";
import { Mark, Wordmark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";

const pillars = [
  ["Problem", "Four plans do not know about each other. A heavy squat day quietly ruins tomorrow's intervals, and a long run quietly ruins the squat. Most apps never say that out loud."],
  ["How Tamreen works", "Goal, plan, train, measure, analyze, recover, adapt. Every screen answers what to do, why, how you performed, or what should change."],
  ["Hybrid training", "Strength, running, cycling, and swimming share one fatigue budget. Tamreen places sessions so they support the event instead of colliding."],
] as const;

const details = [
  ["Live training", "The camera runs an on-device pose model. Scores appear only when the body stays visible. They are 2D camera estimates, not a lab measurement."],
  ["AI coach", "Ask why a session changed. Tamreen shows the factors and waits for you to accept a major change."],
  ["Performance", "Scores appear only when the inputs exist, and each one says how it was calculated."],
  ["Events", "Train for more than one race at once. Primary, secondary, and practice events share one integrated schedule."],
  ["For gyms", "Cameras stay tied to QR, assignment, or a signed-in device. Tamreen does not use facial recognition."],
  ["For coaches", "A coach sees an athlete only after that athlete accepts the link."],
] as const;

export default function LandingPage() {
  return (
    <div className="landing-shell min-w-0">
      <div className="landing-mesh" aria-hidden />
      <div className="landing-orb landing-orb-a" aria-hidden />
      <div className="landing-orb landing-orb-b" aria-hidden />
      <div className="landing-orb landing-orb-c" aria-hidden />
      <div className="landing-grain" aria-hidden />

      <a
        href="#main"
        className="absolute left-4 top-4 z-[100] -translate-y-[200%] rounded-md bg-white px-4 py-2 font-bold text-maroon-deep outline outline-2 outline-offset-2 outline-white transition focus:translate-y-0"
      >
        Skip to main content
      </a>

      <header className="landing-header sticky top-0 z-40 safe-top">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-3.5">
          <Wordmark className="shrink-0 text-sm tracking-[0.04em] text-white sm:text-base" />
          <nav className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2" aria-label="Account">
            <ThemeToggle onDark compact />
            <Link className="btn btn-on-dark hidden md:inline-flex" href="/login">Sign in</Link>
            <Link className="btn btn-gold btn-sm sm:min-h-11 sm:px-4 sm:text-[0.9375rem]" href="/signup">Start training</Link>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="landing-hero relative flex min-h-[min(100dvh-4.25rem,44rem)] flex-col justify-center overflow-hidden px-4 pb-12 pt-8 text-center sm:min-h-[min(100dvh-4.5rem,52rem)] sm:px-6 sm:pb-16 sm:pt-10">
          <div className="landing-hero-sheen pointer-events-none absolute inset-0" aria-hidden />

          <div className="landing-rise relative mx-auto" style={{ animationDelay: "40ms" }}>
            <div className="landing-mark mx-auto overflow-hidden rounded-[1.75rem] ring-1 ring-white/30">
              <Mark size={112} />
            </div>
          </div>

          <p className="landing-rise landing-kicker relative mt-7" style={{ animationDelay: "120ms" }}>
            Plan · Train · Adapt
          </p>

          <h1
            className="landing-rise landing-title relative mx-auto mt-4 max-w-5xl text-balance"
            style={{ animationDelay: "180ms" }}
          >
            TAMREEN AI
          </h1>

          <p
            className="landing-rise relative mx-auto mt-5 max-w-2xl text-balance text-lg font-medium text-white/95 sm:text-2xl sm:leading-snug"
            style={{ animationDelay: "240ms" }}
          >
            One athlete. Multiple sports. One intelligent training system.
          </p>

          <p
            className="landing-rise relative mx-auto mt-4 max-w-xl text-sm leading-relaxed text-white/78 sm:text-base"
            style={{ animationDelay: "300ms" }}
          >
            Strength, running, cycling, and swimming in one adaptive system that understands how every workout affects the next.
          </p>

          <div
            className="landing-rise relative mx-auto mt-8 flex w-full max-w-sm flex-col gap-3 sm:mt-9 sm:max-w-none sm:flex-row sm:justify-center"
            style={{ animationDelay: "360ms" }}
          >
            <Link className="btn btn-gold landing-btn-primary px-7" href="/signup">Start training</Link>
            <a className="btn btn-on-dark px-7" href="#how">See how it works</a>
          </div>
        </section>

        <section className="landing-proof relative z-[1] mx-auto max-w-5xl px-4 pb-4 sm:px-6 sm:pb-6" aria-label="Highlights">
          <div className="landing-proof-row">
            <Metric value="70.3" label="One event, every sport" />
            <Metric value="1" label="Performance model" />
            <Metric value="Why" label="Every change is explained" />
          </div>
        </section>

        <section id="how" className="relative z-[1] mx-auto max-w-5xl scroll-mt-28 px-4 py-14 sm:scroll-mt-24 sm:px-6 sm:py-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="landing-kicker">Built for hybrid athletes</p>
            <h2 className="mt-3 text-balance text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              One plan that knows the whole week
            </h2>
          </div>

          <div className="mt-12 grid gap-8 md:grid-cols-3 md:gap-10">
            {pillars.map(([title, body], index) => (
              <article key={title} className="landing-pillar">
                <span className="landing-pillar-index metric" aria-hidden>{String(index + 1).padStart(2, "0")}</span>
                <h3 className="mt-4 text-xl font-bold text-white">{title}</h3>
                <p className="mt-3 text-sm leading-7 text-white/78">{body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="relative z-[1] mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
          <div className="landing-detail-grid">
            {details.map(([title, body]) => (
              <article key={title} className="landing-detail">
                <h3 className="text-base font-bold text-white">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-white/76">{body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="relative z-[1] mx-auto max-w-3xl px-4 py-12 text-center sm:px-6 sm:py-16">
          <p className="landing-kicker">Illustrative examples, not customer quotes</p>
          <blockquote className="landing-quote mt-5 text-lg font-medium leading-relaxed text-white/92 sm:text-xl sm:leading-relaxed">
            “These lines show the kind of explanation Tamreen is built to give. They are product examples, not testimonials from customers.”
          </blockquote>
        </section>

        <section className="landing-cta relative z-[1] px-4 py-16 text-center sm:px-6 sm:py-24">
          <p className="landing-kicker">Ready when you are</p>
          <h2 className="mt-3 text-balance text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
            Train the whole athlete.
          </h2>
          <Link className="btn btn-gold landing-btn-primary mt-8 px-8" href="/signup">Start training</Link>
        </section>
      </main>

      <footer className="landing-footer relative z-[1] px-4 py-10 text-center text-sm sm:px-6">
        <p>© {new Date().getFullYear()} Tamreen AI. Hybrid athlete training.</p>
        <Link className="mt-3 inline-block text-white/55 underline-offset-4 hover:text-white/80 hover:underline sm:hidden" href="/login">
          Sign in
        </Link>
      </footer>
    </div>
  );
}

function Metric({ value, label }: { value: string; label: string }) {
  return (
    <div className="landing-metric">
      <div className="metric text-2xl font-bold tracking-tight text-white sm:text-3xl">{value}</div>
      <div className="mt-1 text-xs text-white/65 sm:text-sm">{label}</div>
    </div>
  );
}
