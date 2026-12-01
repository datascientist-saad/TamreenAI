import Link from "next/link";
import { Mark, Wordmark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";

const sections = [
  ["Problem", "Four plans do not know about each other. A heavy squat day quietly ruins tomorrow's intervals, and a long run quietly ruins the squat. Most apps never say that out loud."],
  ["How Tamreen works", "Goal, plan, train, measure, analyze, recover, adapt. Every screen answers what to do, why, how you performed, or what should change."],
  ["Hybrid training", "Strength, running, cycling, and swimming share one fatigue budget. Tamreen places sessions so they support the event instead of colliding."],
  ["Live training", "The camera runs an on-device pose model. Scores appear only when the body stays visible. They are 2D camera estimates, not a lab measurement. Placeholders stay labeled as placeholders."],
  ["AI coach", "Ask why a session changed. Tamreen shows the factors and waits for you to accept a major change."],
  ["Performance", "Scores appear only when the inputs exist, and each one says how it was calculated."],
  ["Events", "Train for more than one race at once. Primary, secondary, and practice events share one integrated schedule."],
  ["For gyms", "Cameras stay tied to QR, assignment, or a signed-in device. Tamreen does not use facial recognition."],
  ["For coaches", "A coach sees an athlete only after that athlete accepts the link."],
];

export default function LandingPage() {
  return (
    <div className="landing-shell min-w-0">
      <div className="landing-orb landing-orb-a" aria-hidden />
      <div className="landing-orb landing-orb-b" aria-hidden />
      <div className="landing-orb landing-orb-c" aria-hidden />

      <a
        href="#main"
        className="absolute left-4 top-4 z-[100] -translate-y-[200%] rounded-md bg-white px-4 py-2 font-bold text-maroon-deep outline outline-2 outline-offset-2 outline-white transition focus:translate-y-0"
      >
        Skip to main content
      </a>

      <header className="landing-header sticky top-0 z-40 safe-top">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <Wordmark className="shrink-0 text-sm text-white sm:text-base" />
            <div className="shrink-0 sm:hidden">
              <ThemeToggle onDark compact />
            </div>
          </div>
          <nav className="flex min-w-0 items-center gap-2" aria-label="Account">
            <div className="hidden sm:block">
              <ThemeToggle onDark compact />
            </div>
            <Link className="btn btn-on-dark flex-1 sm:flex-none" href="/login">Sign in</Link>
            <Link className="btn btn-gold flex-1 sm:flex-none" href="/signup">Start training</Link>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="landing-hero relative overflow-hidden px-4 pb-16 pt-8 text-center sm:px-6 sm:pb-24 sm:pt-14">
          <div className="landing-hero-sheen pointer-events-none absolute inset-0" aria-hidden />

          <div className="landing-rise relative mx-auto w-fit" style={{ animationDelay: "40ms" }}>
            <div className="landing-mark overflow-hidden rounded-3xl shadow-[0_20px_60px_rgba(0,0,0,0.35)] ring-1 ring-white/25">
              <Mark size={112} />
            </div>
          </div>

          <p className="landing-rise eyebrow relative mt-6 !text-gold" style={{ animationDelay: "120ms" }}>
            Plan · Train · Adapt
          </p>
          <h1
            className="landing-rise relative mx-auto mt-4 max-w-4xl text-balance text-4xl font-extrabold tracking-tight text-white sm:text-5xl md:text-7xl"
            style={{ animationDelay: "180ms" }}
          >
            TAMREEN AI
          </h1>
          <p
            className="landing-rise relative mx-auto mt-4 max-w-2xl text-balance text-lg font-semibold text-white sm:text-2xl"
            style={{ animationDelay: "240ms" }}
          >
            One athlete. Multiple sports. One intelligent training system.
          </p>
          <p
            className="landing-rise relative mx-auto mt-4 max-w-2xl text-sm text-white/80 sm:text-base"
            style={{ animationDelay: "300ms" }}
          >
            Tamreen combines strength, running, cycling and swimming into one adaptive training system that understands how every workout affects your performance.
          </p>

          <div
            className="landing-rise relative mx-auto mt-8 flex w-full max-w-sm flex-col gap-3 sm:max-w-none sm:flex-row sm:flex-wrap sm:justify-center"
            style={{ animationDelay: "360ms" }}
          >
            <Link className="btn btn-gold" href="/signup">Start training</Link>
            <a className="btn btn-on-dark" href="#how">See how it works</a>
          </div>

          <div
            className="landing-rise landing-metrics relative mx-auto mt-10 grid max-w-3xl gap-4 p-4 text-left sm:mt-12 sm:p-6 md:grid-cols-3"
            style={{ animationDelay: "420ms" }}
          >
            <Metric value="70.3" label="One event, every sport" />
            <Metric value="1" label="Performance model" />
            <Metric value="Why" label="Every change is explained" />
          </div>
        </section>

        <section id="how" className="relative mx-auto grid max-w-6xl scroll-mt-28 gap-3 px-4 py-10 sm:scroll-mt-24 sm:gap-4 sm:px-6 sm:py-16 md:grid-cols-3">
          {sections.map(([title, body], index) => (
            <article
              key={title}
              className="landing-panel landing-rise min-w-0 p-4 sm:p-6"
              style={{ animationDelay: `${480 + index * 40}ms` }}
            >
              <h2 className="text-xl font-bold text-white">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-white/75">{body}</p>
            </article>
          ))}
        </section>

        <section className="relative mx-auto max-w-3xl px-4 pb-10 sm:px-6 sm:pb-16">
          <p className="eyebrow !text-gold/90">Illustrative examples, not customer quotes</p>
          <blockquote className="landing-panel mt-4 p-4 text-base text-white/90 sm:p-6 sm:text-lg">
            “These lines show the kind of explanation Tamreen is built to give. They are product examples, not testimonials from customers.”
          </blockquote>
        </section>

        <section className="landing-cta relative px-4 py-14 text-center sm:px-6 sm:py-20">
          <h2 className="text-balance text-3xl font-extrabold text-white sm:text-4xl">Train the whole athlete.</h2>
          <Link className="btn btn-gold mt-6" href="/signup">Start training</Link>
        </section>
      </main>

      <footer className="landing-footer relative px-4 py-8 text-center text-sm sm:px-6">
        <p>© {new Date().getFullYear()} Tamreen AI. Hybrid athlete training.</p>
      </footer>
    </div>
  );
}

function Metric({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className="metric text-3xl font-bold text-white">{value}</div>
      <div className="text-sm text-white/75">{label}</div>
    </div>
  );
}
