import Link from "next/link";
import { Wordmark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";

export function LandingHeader() {
  return (
    <header className="landing-header relative z-40 min-w-0 safe-top">
      <div className="mx-auto flex min-w-0 max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:gap-3 sm:px-6 sm:py-3.5">
        <Wordmark
          className="min-w-0 text-sm tracking-[0.04em] text-white sm:text-base"
          labelClassName="hidden min-[420px]:inline"
        />
        <nav className="flex shrink-0 items-center gap-1.5 sm:gap-2" aria-label="Account">
          <div className="hidden sm:block">
            <ThemeToggle onDark compact />
          </div>
          <div className="hidden md:block">
            <Link className="btn btn-on-dark" href="/login">Sign in</Link>
          </div>
          <Link className="btn btn-gold btn-sm px-3 sm:min-h-11 sm:px-4 sm:text-[0.9375rem]" href="/signup">
            Start training
          </Link>
        </nav>
      </div>
    </header>
  );
}
