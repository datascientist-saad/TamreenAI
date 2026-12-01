import Image from "next/image";
import { cn } from "@/lib/utils";

export function Mark({ size = 36 }: { size?: number }) {
  return (
    <Image
      src="/images/tamreen-logo.png"
      alt=""
      width={size}
      height={size}
      className="rounded-xl"
      priority
    />
  );
}

export function Wordmark({ className, labelClassName }: { className?: string; labelClassName?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-2 font-bold tracking-tight sm:gap-3", className)}
      aria-label="Tamreen AI"
    >
      <Mark />
      <span className={labelClassName} aria-hidden="true">TAMREEN AI</span>
    </span>
  );
}
