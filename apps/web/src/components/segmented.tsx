import type { ReactNode } from "react";
import { cn } from "@/components/ui";

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
}

const focusRing =
  "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-gold";

/**
 * Grupo de opciones excluyentes hecho con radios nativos (el teclado y los lectores de
 * pantalla funcionan solos). Debe ir dentro de un <fieldset> con su <legend>.
 */
export function Segmented<T extends string>({
  name,
  value,
  onChange,
  options,
  className,
  optionClassName,
}: {
  name: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<SegmentOption<T>>;
  className?: string;
  optionClassName?: (value: T, checked: boolean) => string | undefined;
}) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <label
            key={option.value}
            className={cn(
              "flex min-h-10 cursor-pointer flex-col justify-center gap-0.5 rounded border px-3 py-2 transition-colors duration-150",
              checked
                ? "border-gold/70 bg-gold/10 text-ink"
                : "border-rule text-ink-2 hover:border-rule-strong hover:text-ink",
              focusRing,
              optionClassName?.(option.value, checked),
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={checked}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            <span className="text-sm font-medium">{option.label}</span>
            {option.description && <span className="text-xs text-ink-3">{option.description}</span>}
          </label>
        );
      })}
    </div>
  );
}
