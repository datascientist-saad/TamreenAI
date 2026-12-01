import Link from "next/link";
import { Wordmark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";

export function LandingHeader() {
  return (
    <header className="landing-header relative z-40 safe-top">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-3.5">
        <Wordmark className="shrink-0 text-sm tracking-[0.04em] text-white sm:text-base" />
        <nav className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2" aria-label="Account">
          <ThemeToggle onDark compact />
          <Link className="btn btn-on-dark hidden md:inline-flex" href="/login">Sign in</Link>
          <Link className="btn btn-gold btn-sm sm:min-h-11 sm:px-4 sm:text-[0.9375rem]" href="/signup">Start training</Link>
        </nav>
      </div>
    </header>
  );
}
