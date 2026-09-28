export interface FormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
  /** Valores enviados, para no perderlos si hay un error (nunca incluye contraseñas). */
  values?: Record<string, string>;
}

export const initialFormState: FormState = { status: "idle" };

/** Primer error de cada campo según zod, con el nombre del campo como clave. */
export function fieldErrorsFrom(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    errors[key] ??= issue.message;
  }
  return errors;
}
