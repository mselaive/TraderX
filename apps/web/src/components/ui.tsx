import { RISK_LEVELS, type Direction, type RiskLevel } from "@tradex/core";
import { clsx, type ClassValue } from "clsx";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import { DIRECTION_LABEL, RISK_BG, RISK_LABEL, RISK_TEXT } from "@/lib/labels";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Marca: tres velas en alza. */
export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2 rounded text-base font-semibold text-ink">
      <svg viewBox="0 0 20 20" className="size-5 text-gold" aria-hidden>
        <path d="M4 7v10M10 3v14M16 1v12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="2.5" y="10" width="3" height="5" rx="0.5" fill="currentColor" />
        <rect x="8.5" y="6" width="3" height="8" rx="0.5" fill="currentColor" />
        <rect x="14.5" y="3" width="3" height="8" rx="0.5" fill="currentColor" />
      </svg>
      Tradex
    </Link>
  );
}

const buttonBase =
  "inline-flex h-10 items-center justify-center gap-2 rounded px-4 text-sm font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50";

export const buttonStyles = {
  primary: cn(buttonBase, "bg-gold font-semibold text-gold-ink hover:bg-gold-hover"),
  secondary: cn(buttonBase, "border border-rule-strong bg-transparent text-ink hover:bg-raised"),
  ghost: cn(buttonBase, "px-3 text-ink-2 hover:bg-raised hover:text-ink"),
};

export function Button({
  variant = "primary",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof buttonStyles }) {
  return <button className={cn(buttonStyles[variant], className)} {...props} />;
}

/** Superficie base de la app: borde casi invisible sobre el fondo de la terminal. */
export function Panel({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("rounded-lg border border-rule bg-panel", className)} {...props} />;
}

export function PanelHeader({ title, action, description }: { title: string; action?: ReactNode; description?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-rule px-4 py-3">
      <div className="space-y-0.5">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {description && <p className="text-xs text-ink-3">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, description, action }: { title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-ink">{title}</h1>
        {description && <p className="text-sm text-ink-2">{description}</p>}
      </div>
      {action}
    </div>
  );
}

const fieldBase =
  "h-10 w-full rounded border border-rule bg-inset px-3 text-sm text-ink placeholder:text-ink-4 transition-colors duration-150 hover:border-rule-strong focus:border-gold focus:outline-none aria-invalid:border-bear";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(fieldBase, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(fieldBase, "pr-8", className)} {...props} />;
}

/** Etiqueta, control y mensaje. El mensaje usa el id `${htmlFor}-msg` para aria-describedby. */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-ink-2">
        {label}
      </label>
      {children}
      {(error || hint) && (
        <p id={`${htmlFor}-msg`} className={cn("text-xs", error ? "text-bear" : "text-ink-3")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function FormMessage({ tone, children }: { tone: "error" | "success"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded border px-3 py-2 text-sm",
        tone === "error" ? "border-bear/30 bg-bear/10 text-bear" : "border-bull/30 bg-bull/10 text-bull",
      )}
    >
      {children}
    </p>
  );
}

/** Semáforo segmentado: cuatro tramos que se encienden hasta el nivel de riesgo. */
export function RiskMeter({
  level,
  score,
  showLabel = true,
  className,
}: {
  level: RiskLevel;
  score?: number;
  showLabel?: boolean;
  className?: string;
}) {
  const index = RISK_LEVELS.indexOf(level);
  const description = `Riesgo ${RISK_LABEL[level].toLowerCase()}${score === undefined ? "" : `, ${score} de 100`}`;
  return (
    <span className={cn("inline-flex items-center gap-2", className)} role="img" aria-label={description}>
      <span className="flex gap-0.5" aria-hidden>
        {RISK_LEVELS.map((l, i) => (
          <span key={l} className={cn("h-1.5 w-3.5 rounded-sm", i <= index ? RISK_BG[level] : "bg-raised")} />
        ))}
      </span>
      {showLabel && (
        <span className={cn("text-xs font-medium", RISK_TEXT[level])} aria-hidden>
          {RISK_LABEL[level]}
          {score !== undefined && <span className="ml-1 text-ink-3 tabular-nums">{score}</span>}
        </span>
      )}
    </span>
  );
}

export function DirectionTag({ direction }: { direction: Direction }) {
  return (
    <span className={cn("text-xs font-semibold", direction === "long" ? "text-bull" : "text-bear")}>
      {DIRECTION_LABEL[direction]}
    </span>
  );
}

/** Variación porcentual con color de vela. */
export function Change({ value, className }: { value: number; className?: string }) {
  const text = `${value > 0 ? "+" : ""}${new Intl.NumberFormat("es", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}%`;
  return (
    <span className={cn("tabular-nums", value > 0 ? "text-bull" : value < 0 ? "text-bear" : "text-ink-2", className)}>
      {text}
    </span>
  );
}

export function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs text-ink-3", className)}>
      Tradex es un juego educativo con dinero simulado. Nada de lo que muestra es asesoría financiera.
    </p>
  );
}
