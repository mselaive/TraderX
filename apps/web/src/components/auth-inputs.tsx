"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { Eye, EyeOff } from "@/components/icons";
import { cn } from "@/components/ui";

const inputBase =
  "h-12 w-full rounded-lg border border-rule bg-inset pr-3 pl-11 text-[15px] text-ink placeholder:text-ink-4 transition-colors duration-150 hover:border-rule-strong focus:border-gold focus:outline-none aria-invalid:border-bear";

/** Campo del ingreso: ícono a la izquierda, 48 px de alto y borde dorado al enfocar. */
export function IconInput({ icon, className, ...props }: ComponentProps<"input"> & { icon: ReactNode }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3 [&_svg]:size-[18px]" aria-hidden>
        {icon}
      </span>
      <input className={cn(inputBase, className)} {...props} />
    </div>
  );
}

const RULES = [
  { test: (v: string) => v.length >= 8, text: "8 caracteres o más" },
  { test: (v: string) => /[a-zA-Z]/.test(v), text: "Letras" },
  { test: (v: string) => /\d/.test(v), text: "Números" },
];

const STRENGTH = [
  { label: "Muy débil", className: "bg-bear", text: "text-bear" },
  { label: "Débil", className: "bg-risk-3", text: "text-risk-3" },
  { label: "Aceptable", className: "bg-risk-2", text: "text-risk-2" },
  { label: "Fuerte", className: "bg-bull", text: "text-bull" },
];

/** 0 = muy débil … 3 = fuerte. Fuerte pide las tres reglas y además largo (12+) o variedad. */
function strengthOf(value: string): number {
  const rules = RULES.filter((rule) => rule.test(value)).length;
  if (value.length < 8 || rules < 2) return 0;
  const extras = Number(value.length >= 12) + Number(/[A-Z]/.test(value) && /[a-z]/.test(value)) + Number(/[^a-zA-Z0-9]/.test(value));
  if (rules < 3) return 1;
  return extras >= 1 ? 3 : 2;
}

/** Contraseña con botón para mostrarla y, al registrarse, un medidor de seguridad. */
export function PasswordInput({
  icon,
  showStrength = false,
  className,
  ...props
}: Omit<ComponentProps<"input">, "type"> & { icon: ReactNode; showStrength?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [value, setValue] = useState("");
  const strength = strengthOf(value);

  return (
    <div className="space-y-2">
      <div className="relative">
        <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3 [&_svg]:size-[18px]" aria-hidden>
          {icon}
        </span>
        <input
          type={visible ? "text" : "password"}
          className={cn(inputBase, "pr-12", className)}
          onChange={(e) => setValue(e.target.value)}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-raised hover:text-ink"
          aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
          aria-pressed={visible}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {showStrength && value.length > 0 && (
        <div className="space-y-2" aria-live="polite">
          <div className="flex items-center gap-3">
            <span className="flex flex-1 gap-1" aria-hidden>
              {STRENGTH.map((level, i) => (
                <span
                  key={level.label}
                  className={cn("h-1 flex-1 rounded-full transition-colors duration-200", i <= strength ? STRENGTH[strength]!.className : "bg-raised")}
                />
              ))}
            </span>
            <span className={cn("text-xs font-medium", STRENGTH[strength]!.text)}>{STRENGTH[strength]!.label}</span>
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {RULES.map((rule) => {
              const ok = rule.test(value);
              return (
                <li key={rule.text} className={cn("flex items-center gap-1", ok ? "text-bull" : "text-ink-3")}>
                  <span aria-hidden>{ok ? "✓" : "○"}</span>
                  {rule.text}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
