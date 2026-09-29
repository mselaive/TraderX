"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui";

/** Botón de envío que se desactiva y cambia el texto mientras el formulario se procesa. */
export function SubmitButton({
  children,
  pendingText,
  disabled,
  ...props
}: ComponentProps<typeof Button> & { pendingText: string }) {
  const { pending } = useFormStatus();
  const off = pending || Boolean(disabled);
  return (
    <Button type="submit" disabled={off} aria-disabled={off} {...props}>
      {pending ? pendingText : children}
    </Button>
  );
}
