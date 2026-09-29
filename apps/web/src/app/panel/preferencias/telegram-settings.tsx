"use client";

import { useActionState } from "react";
import { Send } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage, buttonStyles, cn } from "@/components/ui";
import { createTelegramLink, disconnectTelegram, saveTelegramSettings } from "@/lib/actions/telegram";
import { initialFormState } from "@/lib/actions/form-state";

export interface TelegramStatus {
  connected: boolean;
  username: string | null;
  briefing: boolean;
  alerts: boolean;
  signals: boolean;
  weekly: boolean;
  briefingHour: number;
}

function Toggle({ name, label, hint, defaultChecked }: { name: string; label: string; hint: string; defaultChecked: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-rule bg-inset p-4 transition-colors duration-150 hover:border-rule-strong">
      <span className="space-y-0.5">
        <span className="block text-sm font-medium text-ink">{label}</span>
        <span className="block text-xs text-ink-3">{hint}</span>
      </span>
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5 size-5 shrink-0 accent-gold" />
    </label>
  );
}

export function TelegramSettings({ status, botUsername }: { status: TelegramStatus; botUsername: string | null }) {
  const [link, createLink] = useActionState(createTelegramLink, initialFormState);
  const [saved, save] = useActionState(saveTelegramSettings, initialFormState);
  const hour = `${String(status.briefingHour).padStart(2, "0")}:00`;
  const code = link.values?.code;

  if (!botUsername) {
    return <p className="text-sm text-ink-3">El bot de Telegram todavía no está configurado (falta TELEGRAM_BOT_USERNAME en .env).</p>;
  }

  if (!status.connected) {
    return (
      <div className="space-y-4">
        <ul className="space-y-1.5 text-sm text-ink-2">
          <li>• El briefing del día a las {hour}: resumen, noticias, mercado y decisiones.</li>
          <li>• Tus operaciones con un gráfico de cómo se movieron y qué tan cerca están del stop y del objetivo.</li>
          <li>• Un aviso cuando una operación toque el stop, el objetivo o la liquidación.</li>
          <li>• Si quieres, el domingo un resumen de tu semana y de lo que viene.</li>
        </ul>
        {code ? (
          <div className="space-y-3 rounded-lg border border-gold/30 bg-gold/10 p-4">
            <p className="text-sm text-ink">
              Abre el chat con <span className="font-semibold">@{botUsername}</span> y toca <span className="font-semibold">Iniciar</span>. El
              enlace sirve por 15 minutos.
            </p>
            <a
              href={`https://t.me/${botUsername}?start=${code}`}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonStyles.primary, "h-11")}
            >
              <Send />
              Abrir Telegram
            </a>
            <p className="text-xs text-ink-3">Después de tocar Iniciar, recarga esta página para ver la conexión.</p>
          </div>
        ) : (
          <form action={createLink}>
            <SubmitButton pendingText="Generando…" className="h-11">
              <Send />
              Conectar Telegram
            </SubmitButton>
          </form>
        )}
        {link.status === "error" && <FormMessage tone="error">{link.message}</FormMessage>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-sm text-ink-2">
        <span className="size-2 rounded-full bg-bull" aria-hidden />
        Conectado{status.username ? ` como @${status.username}` : ""}. Escribe /briefing en el chat para recibirlo ahora.
      </p>
      <p className="text-xs text-ink-3">
        También puedes pedirle /resultado, /semana (día por día), /liga, /operaciones, /estadisticas, /frenos, /ideas, /estrategias,
        /ordenes, /cerrar, /alerta (por ejemplo /alerta SOL 125) y /alertas. Con /ayuda te los explica.
      </p>
      <form action={save} className="space-y-3">
        <Toggle name="briefing" label={`Briefing diario a las ${hour}`} hint="Resumen, noticias, mercado, decisiones y tus operaciones." defaultChecked={status.briefing} />
        <Toggle name="alerts" label="Avisos de mis operaciones" hint="Cuando una toque el stop, el objetivo o la liquidación." defaultChecked={status.alerts} />
        <Toggle
          name="signals"
          label="Señales al cierre del día"
          hint="Cuando cierra la vela diaria (21:00 en Chile), las señales nuevas de las estrategias probadas: en la prueba se entra en ese momento, no en la mañana."
          defaultChecked={status.signals}
        />
        <Toggle
          name="weekly"
          label="Resumen de la semana"
          hint="El domingo a las 20:00: tu resultado de la semana, cómo cerraron tus operaciones, lo que anotaste en tu diario y los datos de EE.UU. de la semana que viene."
          defaultChecked={status.weekly}
        />
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingText="Guardando…" variant="secondary">
            Guardar avisos
          </SubmitButton>
          {saved.message && <span className={cn("text-sm", saved.status === "error" ? "text-bear" : "text-bull")}>{saved.message}</span>}
        </div>
      </form>
      <form action={disconnectTelegram} className="border-t border-rule pt-4">
        <SubmitButton pendingText="Desconectando…" variant="ghost" className="px-0 text-bear hover:bg-transparent hover:text-bear/80">
          Desconectar Telegram
        </SubmitButton>
      </form>
    </div>
  );
}
