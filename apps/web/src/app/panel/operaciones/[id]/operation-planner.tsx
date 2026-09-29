"use client";

import {
  MAKER_FEE_RATE,
  TAKER_FEE_RATE,
  buildLessons,
  fundingCost,
  isWithinTolerance,
  riskAtStop,
  stopTriggerProblem,
  type AnalysisMode,
  type CorrelatedPosition,
  type ExitPlan,
  type ProtectionMode,
  type RecentFunding,
  type RiskLevel,
} from "@tradex/core";
import Link from "next/link";
import { useActionState, useId, useMemo, useState, type ReactNode } from "react";
import { ZoneAlertButton } from "../../price-alerts";
import { Alert, Clock, Shield } from "@/components/icons";
import { RiskRuler } from "@/components/risk-ruler";
import { Segmented } from "@/components/segmented";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage, Input, RiskMeter, Select, Textarea, cn } from "@/components/ui";
import { openSimulatedPosition } from "@/lib/actions/trading";
import { initialFormState } from "@/lib/actions/form-state";
import type { IdeaRow } from "@/lib/data";
import { describeTargetSteps, type ShrinkingVerdict } from "@/lib/exit-plans";
import { formatNumber, formatPct, formatPrice, formatSignedUsd, formatUsd } from "@/lib/format";
import { distancePct, ideaEntry, riskAt } from "@/lib/idea-risk";

export interface TradePortfolio {
  id: string;
  label: string;
  cash: number;
  /** Valor total del portafolio (con lo abierto): la base de la regla del 1 %. */
  equity: number;
}

/** Una pausa de los frenos de seguridad que afecta a esta moneda. */
export interface PlannerLock {
  title: string;
  detail: string;
  /** null: no tiene hora de término (el máximo de abiertas); untilText dice cuándo termina. */
  until: number | null;
  untilText?: string;
}

const MAX_LEVERAGE = 20;
type OrderType = "mercado" | "limite" | "stop";
const TICKS = [1, 5, 10, 15, 20];
const QUICK_SHARES = [0.1, 0.25, 0.5];
const EXPIRY_OPTIONS = [6, 12, 24, 48];
const HOLD_OPTIONS = [5, 10, 15, 20, 30];
/** Binance acepta tasas de retroceso del stop móvil entre 0,1 % y 10 %. */
const BINANCE_MAX_CALLBACK_PCT = 10;

function suggestedMargin(cash: number): number {
  return Math.max(10, Math.floor((cash * 0.1) / 10) * 10);
}

/** Cuánto se arriesga por operación con la regla clásica: el 1 % del portafolio. */
const RISK_RULE = 0.01;

/**
 * El margen con que perder en el stop (con las comisiones de ida y vuelta) cuesta el 1 % del
 * portafolio: es la forma en que los traders deciden el tamaño, no con un porcentaje fijo del saldo.
 */
function riskSizedMargin(equity: number, leverage: number, stopFraction: number, feeRate: number): number {
  const lossPerDollar = leverage * (stopFraction + feeRate + TAKER_FEE_RATE);
  return lossPerDollar > 0 ? Math.floor((equity * RISK_RULE) / lossPerDollar) : 0;
}

/** "115,2" o "115.2" → 115.2 (sin separador de miles). */
function parseDecimal(text: string): number {
  const clean = text.trim().replace(/\s/g, "");
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean;
  return Number(normalized);
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "bull" | "bear" }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-3">{label}</dt>
      <dd className={cn("text-right font-medium tabular-nums", tone === "bull" ? "text-bull" : tone === "bear" ? "text-bear" : "text-ink")}>{value}</dd>
    </div>
  );
}

/** "BTC long (0,86) y SOL long (0,81)". */
function positionList(items: readonly CorrelatedPosition[]): string {
  const names = items.map((p) => `${p.symbol.replace(/USDT$/, "")} ${p.direction} (${formatNumber(p.correlation, 2, 2)})`);
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`;
}

/**
 * ¿Esta operación se mueve junto con lo que ya tienes? En cripto casi todo sigue a BTC: dos longs
 * en monedas así son, en la práctica, una sola apuesta más grande.
 */
function CorrelationNote({ correlated }: { correlated: readonly CorrelatedPosition[] }) {
  const same = correlated.filter((p) => p.effect === "suma");
  const hedges = correlated.filter((p) => p.effect === "cubre");
  if (same.length === 0 && hedges.length === 0) return null;
  return (
    <p className={cn("text-xs", same.length > 0 ? "text-risk-3" : "text-ink-3")}>
      {same.length > 0 && (
        <>
          Se mueve junto con {same.length === 1 ? "tu" : "tus"} {positionList(same)}: si el mercado se da vuelta, pierden juntas (en la
          práctica, una apuesta más grande).{" "}
        </>
      )}
      {hedges.length > 0 && <>Va en contra de {positionList(hedges)}: una compensa a la otra.</>}
    </p>
  );
}

function PlanToggle({
  name,
  checked,
  onChange,
  title,
  text,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn("rounded-lg border p-3 transition-colors duration-150", checked ? "border-gold/50 bg-gold/5" : "border-rule bg-inset")}>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-gold" />
        <span className="space-y-0.5">
          <span className="block text-sm font-medium text-ink">{title}</span>
          <span className="block text-xs text-ink-3">{text}</span>
        </span>
      </label>
      {children}
    </div>
  );
}

interface StepsInput {
  idea: IdeaRow;
  leverage: number;
  margin: number;
  price: number;
  liquidation: number | null;
  orderType: OrderType;
  /** El precio de la orden: el límite, o el de activación de una orden stop. */
  limitPrice: number | null;
  expiresHours: number;
  breakevenAfter: number | null;
  trail: { distance: number; after: number } | null;
  maxDays: number;
  /** El objetivo se acerca con el tiempo (sólo con plazo máximo). */
  shrinkTarget: boolean;
  /** Toma parcial: la mitad en `price` y el resto hasta `target`; `atR`: el precio es 1R desde la entrada real. */
  partial: { price: number; target: number; atR: boolean } | null;
}

function BinanceSteps({
  idea,
  leverage,
  margin,
  price,
  liquidation,
  orderType,
  limitPrice,
  expiresHours,
  breakevenAfter,
  trail,
  maxDays,
  shrinkTarget,
  partial,
}: StepsInput) {
  const base = idea.symbol.replace(/USDT$/, "");
  const long = idea.direction === "long";
  const size = margin * leverage;
  const entry = orderType !== "mercado" && limitPrice ? limitPrice : price;

  const steps = [
    {
      title: "Entra a Futuros USDⓈ-M",
      text: "En la app o en la web de Binance abre Futuros y elige USDⓈ-M: los contratos perpetuos que se pagan en USDT.",
    },
    { title: `Busca ${idea.symbol}`, text: `Escribe ${base} en el buscador y elige ${idea.symbol} Perpetuo.` },
    {
      title: `Margen Aislado y ${leverage}x`,
      text: `Arriba del formulario cambia Cruzado por Aislado, para arriesgar sólo lo que pongas en esta operación. Después ajusta el apalancamiento a ${leverage}x.`,
    },
    orderType === "stop" && limitPrice
      ? {
          title: `Orden Stop Market en ${formatPrice(limitPrice)}`,
          text: `Elige Stop Market y escribe ${formatPrice(limitPrice)} como precio de activación (Stop Price). Se activa si el precio ${long ? "sube" : "baja"} hasta ahí y entra a mercado, con la comisión de taker (0,05 %). Si no se activa en ${expiresHours} horas, cancélala, como hace Tradex.`,
        }
      : orderType === "limite" && limitPrice
      ? {
          title: `Orden Límite en ${formatPrice(limitPrice)}`,
          text: `Elige Límite y escribe ${formatPrice(limitPrice)}. Sólo se ejecuta si el precio llega ahí. En "TIF" puedes elegir GTD para que venza sola en ${expiresHours} horas, como aquí. Al esperar en el libro pagas la comisión de maker (0,02 %), no la de taker (0,05 %).`,
        }
      : {
          title: "Orden de Mercado",
          text: `Elige Mercado: entra al tiro al mejor precio disponible (ahora cerca de ${formatPrice(price)}).`,
        },
    {
      title: `Tamaño: ${formatNumber(size, 2)} USDT`,
      text: `Con ${leverage}x, una posición de ${formatNumber(size, 2)} USDT usa ${formatNumber(margin, 2)} USDT de tu saldo como margen.`,
    },
    {
      title: "Activa TP/SL",
      text: `Marca TP/SL: Take Profit en ${formatPrice(partial ? partial.target : Number(idea.target_1))} y Stop Loss en ${formatPrice(Number(idea.stop))}. Así se cierra sola, igual que en Tradex.`,
    },
    {
      title: long ? "Presiona Comprar/Long" : "Presiona Vender/Short",
      text: long ? "Es el botón verde: ganas si el precio sube." : "Es el botón rojo: ganas si el precio baja.",
    },
    {
      title: "Revisa la posición",
      text:
        liquidation === null
          ? "En Posiciones confirma que el TP/SL quedó activo. A 1x no hay precio de liquidación."
          : `En Posiciones confirma que la liquidación esté cerca de ${formatPrice(liquidation)} y que el TP/SL quedó activo.`,
    },
  ];
  if (partial) {
    steps.push(
      partial.atR
        ? {
            title: `Toma la mitad al ganar 1R (cerca de ${formatPrice(partial.price)})`,
            text: `Cuando entres, crea una orden Límite de cierre (Reduce Only) por la mitad de la posición donde ganas lo mismo que arriesgas: tu entrada ${long ? "más" : "menos"} la distancia al stop (con el precio de ahora, ${formatPrice(partial.price)}). Cuando se ejecute, edita el Stop Loss y ponlo en tu entrada: el resto ya no puede perder.`,
          }
        : {
            title: `Toma la mitad en ${formatPrice(partial.price)}`,
            text: `Crea una orden Límite de cierre (Reduce Only) por la mitad de la posición en ${formatPrice(partial.price)}. Cuando se ejecute, edita el Stop Loss y ponlo en tu entrada (${formatPrice(entry)}): el resto ya no puede perder.`,
          },
    );
  }
  if (breakevenAfter !== null) {
    const trigger = long ? entry + breakevenAfter : entry - breakevenAfter;
    steps.push({
      title: "Mueve el stop a la entrada",
      text: `Cuando el precio llegue a ${formatPrice(trigger)}, edita el Stop Loss de la posición y ponlo en ${formatPrice(entry)} (tu entrada). Binance no lo hace solo: pon una alerta de precio para acordarte.`,
    });
  }
  if (trail) {
    const callback = (trail.distance / entry) * 100;
    const activation = long ? entry + trail.after : entry - trail.after;
    steps.push({
      title: "Stop móvil (Trailing Stop)",
      text:
        callback <= BINANCE_MAX_CALLBACK_PCT
          ? `Crea una orden Trailing Stop para cerrar: tasa de retroceso ${formatNumber(callback, 1)}% y precio de activación ${formatPrice(activation)}. Sigue al precio y cierra si se devuelve ese porcentaje.`
          : `El stop móvil es de ${formatNumber(callback, 1)}%, más de lo que acepta Binance (10%): usa 10% o muévelo a mano cada día.`,
    });
  }
  if (maxDays > 0 && shrinkTarget) {
    steps.push({
      title: "Acerca el Take Profit con el tiempo",
      text: `Binance no lo hace solo: edita el TP de la posición en esas fechas. ${describeTargetSteps(idea.direction, entry, partial ? partial.target : Number(idea.target_1), maxDays)}`,
    });
  }
  if (maxDays > 0) {
    steps.push({
      title: `Cierra en ${maxDays} días si no pasó nada`,
      text: `Binance no cierra por tiempo: pon un recordatorio. Si en ${maxDays} días no tocó el stop ni el objetivo, cierra a mercado, como hace Tradex.`,
    });
  }

  return (
    <section aria-labelledby="binance-titulo" className="space-y-4 rounded-xl border border-rule bg-panel p-5">
      <div className="space-y-1">
        <h2 id="binance-titulo" className="text-lg font-semibold text-ink">
          Cómo hacerla en Binance
        </h2>
        <p className="text-sm text-ink-2">Con los valores que elegiste arriba. Cambian si mueves el apalancamiento, el monto o el tipo de orden.</p>
      </div>
      <ol className="space-y-3">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-gold/15 text-sm font-semibold text-gold tabular-nums">
              {i + 1}
            </span>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-ink">{step.title}</p>
              <p className="text-sm text-ink-2">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="flex gap-2 rounded-lg border border-risk-3/30 bg-risk-3/10 px-3 py-2.5 text-xs text-ink-2">
        <Alert className="mt-0.5 size-4 shrink-0 text-risk-3" />
        Tradex no se conecta a Binance ni opera por ti. Esto es educativo, no una recomendación: con dinero real puedes perder todo
        lo que pongas.
      </p>
    </section>
  );
}

export function OperationPlanner({
  idea,
  mode,
  price,
  maxRisk,
  maxLeverage,
  portfolios,
  plan,
  strategyName,
  shrinkVerdict,
  partialVerdict,
  locks,
  correlated,
  riskBudget,
  protectionMode,
  agenda,
  funding,
  timeZone,
  now,
}: {
  idea: IdeaRow;
  mode: AnalysisMode;
  /** Precio actual (de Binance al abrir la página, o de la foto del mercado). */
  price: number;
  maxRisk: RiskLevel;
  maxLeverage: number;
  portfolios: TradePortfolio[];
  /** Plan de salida de la estrategia que propone la idea (si la propone una). */
  plan: ExitPlan | null;
  strategyName: string | null;
  /** Qué le pasó a la estrategia de la idea en la prueba con el objetivo que se acerca (si la propone una). */
  shrinkVerdict: ShrinkingVerdict | null;
  /** Qué le pasó a la estrategia en la prueba tomando la mitad a 1R (sólo ideas de estrategias). */
  partialVerdict: ShrinkingVerdict | null;
  locks: PlannerLock[];
  /** Tus posiciones abiertas que se mueven con esta moneda (correlación de los últimos 90 días) y en qué portafolios están. */
  correlated: Array<CorrelatedPosition & { portfolioIds: string[] }>;
  /**
   * Riesgo abierto (la regla del 6 %): el máximo y, en cada portafolio, lo que se perdería hoy si
   * todo tocara el stop y su valor. null si está apagado.
   */
  riskBudget: { maxPct: number; byPortfolio: Record<string, { openRisk: number; equity: number }> } | null;
  protectionMode: ProtectionMode;
  /** Los datos de EE.UU. de las próximas 24 horas, ya en palabras ("Mañana 09:30: IPC (inflación)"). */
  agenda: string[];
  /** El funding de la última semana de este perpetuo (null si Binance no respondió). */
  funding: RecentFunding | null;
  timeZone: string;
  /** Hora de la petición (ms), para mostrar cuándo vencería una orden límite. */
  now: number;
}) {
  const id = useId();
  const [state, action] = useActionState(openSimulatedPosition, initialFormState);
  const [leverage, setLeverage] = useState(idea.leverage);
  const [portfolioId, setPortfolioId] = useState(portfolios[0]?.id ?? "");
  const selected = portfolios.find((p) => p.id === portfolioId) ?? portfolios[0];
  const [marginText, setMarginText] = useState(() => String(suggestedMargin(selected?.cash ?? 0)));

  const zoneMid = ideaEntry(idea);
  const [orderType, setOrderType] = useState<OrderType>("mercado");
  const [limitText, setLimitText] = useState(() => formatPrice(zoneMid).replace(/\./g, ""));
  // Orden stop: por defecto, entrar cuando el precio llegue a la zona (si todavía no llega) o medio
  // día normal más allá del precio de ahora, del lado de la ruptura.
  const [stopText, setStopText] = useState(() => {
    const low = Number(idea.entry_low);
    const high = Number(idea.entry_high);
    const step = Math.max(price * 0.002, ((Number(idea.atr_pct) / 100) * price) / 2);
    const level = idea.direction === "long" ? (price < low ? low : price + step) : price > high ? high : price - step;
    return formatPrice(level).replace(/\./g, "");
  });
  const [expiresHours, setExpiresHours] = useState(24);
  const [breakeven, setBreakeven] = useState(plan?.breakevenAfter != null);
  const [trailing, setTrailing] = useState(plan?.trailDistance != null);
  const [holdOn, setHoldOn] = useState(plan?.maxHoldHours != null);
  const [maxDays, setMaxDays] = useState(() => (plan?.maxHoldHours ? Math.round(plan.maxHoldHours / 24) : 10));
  const [shrinkOn, setShrinkOn] = useState(false);
  const [partialOn, setPartialOn] = useState(false);

  const risk = useMemo(() => riskAt(idea, mode, leverage), [idea, mode, leverage]);
  const lessons = useMemo(() => buildLessons(risk, leverage, Number(idea.atr_pct)), [risk, leverage, idea.atr_pct]);
  const m = risk.metrics;
  const stop = Number(idea.stop);
  const target = Number(idea.target_1);
  const long = idea.direction === "long";
  const atr = (Number(idea.atr_pct) / 100) * zoneMid;

  const limitPrice = parseDecimal(limitText);
  const validLimit = Number.isFinite(limitPrice) && limitPrice > 0 && (long ? limitPrice > stop && limitPrice < target : limitPrice < stop && limitPrice > target);
  const stopTrigger = parseDecimal(stopText);
  // Como en el servidor: del lado de la ruptura, entre el stop y el objetivo, y a no más de 3 días normales.
  const stopProblem =
    stopTriggerProblem(idea.direction, stopTrigger, price, stop, target) ??
    (atr > 0 && Math.abs(stopTrigger - price) > 3 * atr ? "El precio de activación está demasiado lejos del precio de ahora." : null);
  const validStop = stopProblem === null;
  const entry = orderType === "limite" && validLimit ? limitPrice : orderType === "stop" && validStop ? stopTrigger : price;
  const riskDistance = Math.abs(entry - stop);
  const breakevenAfter = breakeven ? (plan?.breakevenAfter ?? riskDistance) : null;
  // Toma parcial: la mitad en el objetivo 1 y el resto hasta el 2; si la idea no tiene objetivo 2,
  // la mitad al ganar lo que arriesga (1R) y el resto hasta el objetivo.
  const target2 = idea.target_2 === null ? null : Number(idea.target_2);
  const partialPrice = target2 !== null ? target : long ? entry + riskDistance : entry - riskDistance;
  const finalTarget = partialOn && target2 !== null ? target2 : target;
  const partialUsable = long ? partialPrice > entry && partialPrice < finalTarget : partialPrice < entry && partialPrice > finalTarget;
  const partial = partialOn && partialUsable ? { price: partialPrice, target: finalTarget, atR: target2 === null } : null;
  const trail = trailing ? { distance: plan?.trailDistance ?? (atr > 0 ? 2 * atr : riskDistance), after: plan?.trailAfter ?? riskDistance } : null;

  const margin = parseDecimal(marginText);
  const validMargin = Number.isFinite(margin) && margin > 0 ? margin : 0;
  const size = validMargin * leverage;
  const qty = size / entry;
  const gainAt = (price: number) => (long ? price - entry : entry - price) * qty;
  // Con toma parcial, lo que se gana si llega al objetivo es la mitad en cada precio.
  const atTarget = partial ? 0.5 * gainAt(partial.price) + 0.5 * gainAt(partial.target) : gainAt(target);
  const atStop = (long ? stop - entry : entry - stop) * qty;
  // La límite espera en el libro (maker); la stop entra a mercado al activarse (taker).
  const entryFeeRate = orderType === "limite" ? MAKER_FEE_RATE : TAKER_FEE_RATE;
  const riskMargin = selected ? riskSizedMargin(selected.equity, leverage, riskDistance / entry, entryFeeRate) : 0;
  // Lo más que se puede poner con el saldo disponible, contando la comisión de entrada.
  const affordable = selected ? Math.floor(selected.cash / (1 + leverage * entryFeeRate)) : 0;
  const fees = size * (entryFeeRate + TAKER_FEE_RATE);
  // El funding de mantenerla hasta su plazo (o una semana, si no tiene), con la tasa de la última semana.
  const fundingDays = holdOn ? maxDays : 7;
  const fundingEstimate = funding && size > 0 ? fundingCost(idea.direction, size, funding, fundingDays) : null;
  const tooMuch = selected ? validMargin * (1 + leverage * entryFeeRate) > selected.cash : true;
  const overRisk = !isWithinTolerance(risk.level, maxRisk);
  // Riesgo abierto del portafolio elegido con esta operación: lo que se perdería si todo tocara el
  // stop, en % de ese portafolio (cada uno es una cuenta aparte).
  const budget = riskBudget && selected ? (riskBudget.byPortfolio[selected.id] ?? null) : null;
  const tradeRisk = validMargin > 0 ? riskAtStop({ direction: idea.direction, entry, stop, quantity: qty, margin: validMargin }) : 0;
  const heatNow = budget ? (budget.openRisk / budget.equity) * 100 : 0;
  const heatAfter = budget ? ((budget.openRisk + tradeRisk) / budget.equity) * 100 : 0;
  const overHeat = riskBudget !== null && budget !== null && validMargin > 0 && heatAfter > riskBudget.maxPct;
  const blocked = protectionMode === "bloquear" && (locks.length > 0 || overHeat);
  const untilFormat = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone });
  const expiry = new Date(now + expiresHours * 3_600_000);

  if (!selected) return null;

  return (
    <div className="space-y-6">
      <section aria-labelledby={`${id}-titulo`} className="space-y-5 rounded-xl border border-gold/30 bg-panel p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id={`${id}-titulo`} className="text-lg font-semibold text-ink">
            Agregar a mis operaciones del día
          </h2>
          <RiskMeter level={risk.level} score={risk.score} />
        </div>

        {locks.length > 0 && (
          <div className={cn("space-y-2 rounded-lg border p-3 text-sm", blocked ? "border-bear/40 bg-bear/10" : "border-risk-3/40 bg-risk-3/10")}>
            <p className="flex items-center gap-2 font-semibold text-ink">
              <Shield className={cn("size-4", blocked ? "text-bear" : "text-risk-3")} />
              {blocked ? "Tus frenos de seguridad están activos" : "Tus frenos de seguridad avisan"}
            </p>
            <ul className="space-y-1.5 text-xs text-ink-2">
              {locks.map((lock) => (
                <li key={lock.title}>
                  <span className="font-medium text-ink">{lock.title}</span>{" "}
                  {lock.until === null ? (lock.untilText ?? "mientras siga activo") : `hasta el ${untilFormat.format(lock.until)}`}. {lock.detail}
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-3">
              {blocked ? "Elegiste bloquear: no puedes agregar operaciones mientras estén activos." : "Puedes agregarla igual."} Se cambia en{" "}
              <Link href="/panel/preferencias#frenos" className="text-gold hover:text-gold-hover">
                Preferencias
              </Link>
              .
            </p>
          </div>
        )}

        {agenda.length > 0 && (
          <p className="flex gap-2 rounded-lg border border-risk-3/30 bg-risk-3/10 px-3 py-2.5 text-xs text-ink-2">
            <Clock className="mt-0.5 size-4 shrink-0 text-risk-3" />
            <span>
              <span className="font-medium text-ink">Datos de EE.UU. en las próximas 24 horas: </span>
              {agenda.join(" · ")}. Suelen mover al cripto en minutos: un stop ajustado puede saltar por el movimiento del momento.
            </span>
          </p>
        )}

        {(price < Number(idea.entry_low) || price > Number(idea.entry_high)) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rule bg-inset px-3 py-2 text-xs text-ink-2">
            <span>
              El precio ({formatPrice(price)}) está fuera de la zona de la idea ({formatPrice(Number(idea.entry_low))} –{" "}
              {formatPrice(Number(idea.entry_high))}).
            </span>
            <ZoneAlertButton base={idea.symbol.replace(/USDT$/, "")} price={price} zoneLow={Number(idea.entry_low)} zoneHigh={Number(idea.entry_high)} />
          </div>
        )}

        <form action={action} className="space-y-5">
          <input type="hidden" name="ideaId" value={idea.id} />
          <input type="hidden" name="leverage" value={leverage} />
          <input
            type="hidden"
            name="limitPrice"
            value={orderType === "limite" && validLimit ? String(limitPrice) : orderType === "stop" && validStop ? String(stopTrigger) : ""}
          />
          <input type="hidden" name="maxDays" value={holdOn ? maxDays : 0} />

          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium text-ink-2">Cómo entrar</legend>
            <Segmented
              name="orderType"
              value={orderType}
              onChange={setOrderType}
              className="grid grid-cols-3"
              options={[
                { value: "mercado", label: "Ahora", description: `A mercado, cerca de ${formatPrice(price)}` },
                { value: "limite", label: "Límite", description: "Espera un precio mejor" },
                { value: "stop", label: "Si rompe", description: "Entra al pasar un nivel" },
              ]}
            />
            {orderType === "stop" && (
              <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2 pt-1">
                <div className="space-y-1">
                  <label htmlFor={`${id}-stop`} className="text-xs text-ink-3">
                    Precio de activación
                  </label>
                  <Input
                    id={`${id}-stop`}
                    inputMode="decimal"
                    autoComplete="off"
                    value={stopText}
                    onChange={(e) => setStopText(e.target.value)}
                    aria-invalid={!validStop || undefined}
                    aria-describedby={`${id}-stop-msg`}
                    className="tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${id}-stop-expiry`} className="text-xs text-ink-3">
                    Espera
                  </label>
                  <Select id={`${id}-stop-expiry`} name="expiresHours" value={expiresHours} onChange={(e) => setExpiresHours(Number(e.target.value))}>
                    {EXPIRY_OPTIONS.map((h) => (
                      <option key={h} value={h}>
                        {h} horas
                      </option>
                    ))}
                  </Select>
                </div>
                <p id={`${id}-stop-msg`} className={cn("col-span-2 flex gap-1.5 text-xs", validStop ? "text-ink-3" : "text-bear")}>
                  <Clock className="mt-0.5 size-3.5 shrink-0" />
                  {validStop
                    ? `Entra a mercado si ${long ? "sube" : "baja"} a ${formatPrice(stopTrigger)} antes del ${untilFormat.format(expiry)}; si no, vence sola. Es la Stop Market de Binance: para entrar en una ruptura, o cuando el precio llegue a la zona, sin mirar la pantalla.`
                    : stopProblem}
                </p>
              </div>
            )}
            {orderType === "limite" && (
              <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2 pt-1">
                <div className="space-y-1">
                  <label htmlFor={`${id}-limit`} className="text-xs text-ink-3">
                    Precio límite
                  </label>
                  <Input
                    id={`${id}-limit`}
                    inputMode="decimal"
                    autoComplete="off"
                    value={limitText}
                    onChange={(e) => setLimitText(e.target.value)}
                    aria-invalid={!validLimit || undefined}
                    aria-describedby={`${id}-limit-msg`}
                    className="tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${id}-expiry`} className="text-xs text-ink-3">
                    Espera
                  </label>
                  <Select id={`${id}-expiry`} name="expiresHours" value={expiresHours} onChange={(e) => setExpiresHours(Number(e.target.value))}>
                    {EXPIRY_OPTIONS.map((h) => (
                      <option key={h} value={h}>
                        {h} horas
                      </option>
                    ))}
                  </Select>
                </div>
                <p id={`${id}-limit-msg`} className={cn("col-span-2 flex gap-1.5 text-xs", validLimit ? "text-ink-3" : "text-bear")}>
                  <Clock className="mt-0.5 size-3.5 shrink-0" />
                  {validLimit
                    ? `Se ejecuta si ${long ? "baja" : "sube"} a ${formatPrice(limitPrice)} antes del ${untilFormat.format(expiry)}; si no, vence sola. Zona de la idea: ${formatPrice(Number(idea.entry_low))} – ${formatPrice(Number(idea.entry_high))}.`
                    : "El precio límite tiene que quedar entre el stop y el objetivo."}
                </p>
              </div>
            )}
          </fieldset>

          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <label htmlFor={`${id}-lev`} className="text-sm font-medium text-ink-2">
                Apalancamiento
              </label>
              <span className="text-xs text-ink-3">
                Recomendado <span className="font-medium text-gold">{idea.leverage}x</span> · tu máximo {maxLeverage}x
              </span>
            </div>
            <div className="flex items-center gap-4">
              <div className="flex-1">
                <input
                  id={`${id}-lev`}
                  type="range"
                  min={1}
                  max={MAX_LEVERAGE}
                  value={leverage}
                  onChange={(e) => setLeverage(Number(e.target.value))}
                  className="w-full accent-gold"
                  aria-valuetext={`${leverage}x`}
                />
                <div className="relative h-4 text-xs text-ink-3 tabular-nums" aria-hidden>
                  {TICKS.map((tick) => (
                    <span
                      key={tick}
                      className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full"
                      style={{ left: `${((tick - 1) / (MAX_LEVERAGE - 1)) * 100}%` }}
                    >
                      {tick}x
                    </span>
                  ))}
                </div>
              </div>
              <span className={cn("w-14 text-right text-2xl font-bold tabular-nums", leverage > maxLeverage ? "text-risk-4" : "text-gold")}>
                {leverage}x
              </span>
            </div>
          </div>

          {portfolios.length > 1 ? (
            <div className="space-y-1.5">
              <label htmlFor={`${id}-portfolio`} className="block text-sm font-medium text-ink-2">
                Portafolio
              </label>
              <Select
                id={`${id}-portfolio`}
                name="portfolioId"
                value={portfolioId}
                onChange={(e) => {
                  setPortfolioId(e.target.value);
                  const next = portfolios.find((p) => p.id === e.target.value);
                  if (next) setMarginText(String(suggestedMargin(next.cash)));
                }}
              >
                {portfolios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <input type="hidden" name="portfolioId" value={selected.id} />
          )}

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between">
              <label htmlFor={`${id}-margin`} className="text-sm font-medium text-ink-2">
                Cuánto pones (margen)
              </label>
              <span className="text-xs text-ink-3">Disponible {formatUsd(selected.cash)}</span>
            </div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  id={`${id}-margin`}
                  name="margin"
                  inputMode="decimal"
                  autoComplete="off"
                  value={marginText}
                  onChange={(e) => setMarginText(e.target.value)}
                  aria-invalid={tooMuch || undefined}
                  className="h-11 pr-12 tabular-nums"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-ink-3">US$</span>
              </div>
              {QUICK_SHARES.map((share) => (
                <button
                  key={share}
                  type="button"
                  onClick={() => setMarginText(String(Math.max(10, Math.floor(selected.cash * share))))}
                  className="h-11 rounded border border-rule px-2.5 text-xs font-medium text-ink-2 transition-colors duration-150 hover:border-rule-strong hover:text-ink"
                >
                  {share * 100}%
                </button>
              ))}
            </div>
            {riskMargin >= 10 && (
              <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-ink-3">
                <span>
                  Regla del 1%: con {formatUsd(Math.min(riskMargin, affordable))} de margen, si toca el stop pierdes{" "}
                  {riskMargin <= affordable
                    ? `el 1% de tu portafolio (${formatUsd(selected.equity * RISK_RULE)}).`
                    : `menos del 1%: no te alcanza el saldo para arriesgar más.`}
                </span>
                <button
                  type="button"
                  onClick={() => setMarginText(String(Math.min(riskMargin, affordable)))}
                  className="font-medium text-gold hover:text-gold-hover"
                >
                  Usar
                </button>
              </p>
            )}
            {riskBudget && budget && validMargin > 0 && (
              <p className={cn("text-xs", overHeat ? "font-medium text-risk-4" : "text-ink-3")}>
                Riesgo abierto: si todo lo abierto en este portafolio tocara el stop perderías {formatNumber(heatNow, 1)}% de él; con esta,{" "}
                {formatNumber(heatAfter, 1)}% (tu máximo: {riskBudget.maxPct}%).
                {overHeat && (protectionMode === "bloquear" ? " Baja el monto para no pasarlo." : " Puedes agregarla igual, es dinero simulado.")}
              </p>
            )}
            <CorrelationNote correlated={correlated.filter((c) => c.portfolioIds.includes(selected.id))} />
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-ink-2">Cómo manejarla después</legend>
            {strategyName && plan && <p className="text-xs text-ink-3">Viene marcado lo que hace {strategyName} en su prueba con el pasado.</p>}
            <PlanToggle
              name="breakeven"
              checked={breakeven}
              onChange={setBreakeven}
              title="Stop a la entrada al ganar 1R"
              text={`Cuando gane lo mismo que arriesga (${formatPrice(long ? entry + (breakevenAfter ?? riskDistance) : entry - (breakevenAfter ?? riskDistance))}), el stop sube a tu entrada: desde ahí ya no puedes perder.`}
            />
            <PlanToggle
              name="trailing"
              checked={trailing}
              onChange={setTrailing}
              title="Stop móvil"
              text={
                trail
                  ? `Desde que el precio llegue a ${formatPrice(long ? entry + trail.after : entry - trail.after)}, el stop lo sigue a ${formatPct((trail.distance / entry) * 100)} de distancia: deja correr las ganancias y protege lo ganado.`
                  : "El stop sigue al precio cuando la operación va ganando: deja correr las ganancias y protege lo ganado."
              }
            />
            <PlanToggle
              name="partial"
              checked={partialOn}
              onChange={setPartialOn}
              title={target2 !== null ? "Tomar la mitad en el objetivo 1" : "Tomar la mitad al ganar lo que arriesgas"}
              text={
                partialUsable || !partialOn
                  ? target2 !== null
                    ? `Al llegar a ${formatPrice(target)} se cierra la mitad y el resto sigue hasta el objetivo 2 (${formatPrice(target2)}), con el stop en tu entrada: esa mitad ya quedó ganada.`
                    : `Al ganar lo mismo que arriesgas (${orderType === "limite" ? "" : "cerca de "}${formatPrice(partialPrice)}: se mide desde tu entrada real) se cierra la mitad y el resto sigue hasta el objetivo (${formatPrice(target)}), con el stop en tu entrada.`
                  : "Con este precio de entrada, la toma parcial quedaría fuera del camino al objetivo: no se puede usar."
              }
            >
              {partialVerdict && (
                <p
                  className={cn(
                    "mt-2 pl-7 text-xs",
                    partialVerdict.tone === "bull" ? "text-bull" : partialVerdict.tone === "bear" ? "text-risk-4" : "text-ink-2",
                  )}
                >
                  {partialVerdict.text}
                </p>
              )}
            </PlanToggle>
            <PlanToggle
              name="hold"
              checked={holdOn}
              onChange={setHoldOn}
              title="Cerrar si pasa mucho tiempo"
              text="Si no toca el stop ni el objetivo, se cierra al precio de ese momento: tu dinero no queda atrapado en una idea que no se movió."
            >
              {holdOn && (
                <div className="mt-2 space-y-3 pl-7">
                  <div className="flex items-center gap-2 text-xs text-ink-3">
                    <label htmlFor={`${id}-days`}>Después de</label>
                    <Select id={`${id}-days`} value={maxDays} onChange={(e) => setMaxDays(Number(e.target.value))} className="h-8 w-28 text-xs">
                      {[...new Set([...HOLD_OPTIONS, maxDays])].sort((a, b) => a - b).map((d) => (
                        <option key={d} value={d}>
                          {d} días
                        </option>
                      ))}
                    </Select>
                  </div>
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                    <input
                      type="checkbox"
                      name="shrinkTarget"
                      checked={shrinkOn}
                      onChange={(e) => setShrinkOn(e.target.checked)}
                      className="mt-0.5 size-3.5 shrink-0 accent-gold"
                    />
                    <span className="space-y-1">
                      <span className="block text-sm font-medium text-ink">Y pedir menos ganancia mientras pasa el tiempo</span>
                      <span className="block text-ink-3">{describeTargetSteps(idea.direction, entry, finalTarget, maxDays)}</span>
                      {shrinkVerdict && (
                        <span
                          className={cn(
                            "block",
                            shrinkVerdict.tone === "bull" ? "text-bull" : shrinkVerdict.tone === "bear" ? "text-risk-4" : "text-ink-2",
                          )}
                        >
                          {shrinkVerdict.text}
                        </span>
                      )}
                    </span>
                  </label>
                </div>
              )}
            </PlanToggle>
          </fieldset>

          <div className="space-y-1.5">
            <label htmlFor={`${id}-reason`} className="block text-sm font-medium text-ink-2">
              ¿Por qué entras? <span className="font-normal text-ink-3">(opcional, para tu diario)</span>
            </label>
            <Textarea
              id={`${id}-reason`}
              name="reason"
              maxLength={280}
              rows={2}
              placeholder="Por ejemplo: rompió el máximo de 20 días con volumen y BTC acompaña."
            />
            <p className="text-xs text-ink-3">Al cerrarla lo vuelves a ver junto a lo que pasó, y anotas qué aprendiste. Sólo lo ves tú.</p>
          </div>

          <dl className="space-y-2 rounded-lg bg-inset p-4 text-sm">
            <Row label="Tamaño de la posición" value={formatUsd(size)} />
            <Row
              label={partial ? `Si llega al objetivo (la mitad en ${formatPrice(partial.price)} y la mitad en ${formatPrice(partial.target)})` : `Si toca el objetivo (${formatPrice(target)})`}
              value={`${formatSignedUsd(atTarget)} (${formatPct((atTarget / (validMargin || 1)) * 100, 1, true)})`}
              tone="bull"
            />
            <Row
              label={`Si toca el stop (${formatPrice(stop)})`}
              value={`${formatSignedUsd(atStop)} (${formatPct((atStop / (validMargin || 1)) * 100, 1)})`}
              tone="bear"
            />
            <Row
              label="Liquidación"
              value={
                m.liquidationPrice === null ? "No hay a 1x" : `${formatPrice(m.liquidationPrice)} (a ${formatNumber(distancePct(price, m.liquidationPrice), 1)}%)`
              }
            />
            <Row label={orderType === "limite" ? "Comisiones (límite al entrar)" : "Comisiones (abrir y cerrar)"} value={`≈ ${formatUsd(fees)}`} />
            {fundingEstimate !== null && funding && (
              <Row
                label={`Funding en ${fundingDays} días (con la tasa de la última semana, cada ${funding.intervalHours} h)`}
                value={
                  Math.abs(fundingEstimate) < 0.005
                    ? "≈ 0 US$"
                    : `≈ ${formatSignedUsd(-fundingEstimate)} (${fundingEstimate > 0 ? "pagas" : "cobras"})`
                }
                tone={fundingEstimate > 0.005 ? "bear" : fundingEstimate < -0.005 ? "bull" : undefined}
              />
            )}
          </dl>

          {(overRisk || leverage > maxLeverage) && (
            <p className="flex gap-2 text-xs font-medium text-risk-4">
              <Alert className="mt-0.5 size-4 shrink-0" />
              {leverage > maxLeverage ? `Está sobre tu apalancamiento máximo (${maxLeverage}x).` : "Está sobre tu límite de riesgo."} Puedes
              agregarla igual, es dinero simulado.
            </p>
          )}

          <SubmitButton
            pendingText="Agregando…"
            disabled={tooMuch || validMargin <= 0 || blocked || (orderType === "limite" && !validLimit) || (orderType === "stop" && !validStop)}
            className={cn("h-12 w-full text-base", long ? "bg-bull hover:bg-bull/85" : "bg-bear hover:bg-bear/85")}
          >
            {orderType === "limite" ? "Poner la orden límite" : orderType === "stop" ? "Poner la orden stop" : "Agregar a mis operaciones del día"}
          </SubmitButton>
          {tooMuch && validMargin > 0 && <p className="text-center text-xs text-bear">No te alcanza el saldo: baja el monto.</p>}
          {state.message && (
            <div className="space-y-2">
              <FormMessage tone={state.status === "error" ? "error" : "success"}>{state.message}</FormMessage>
              {state.status === "success" && (
                <Link href="/panel/operaciones" className="block text-center text-sm font-medium text-gold hover:text-gold-hover">
                  Ver mis operaciones del día
                </Link>
              )}
            </div>
          )}
        </form>
      </section>

      <section aria-labelledby={`${id}-riesgo`} className="space-y-4 rounded-xl border border-rule bg-panel p-5">
        <h2 id={`${id}-riesgo`} className="text-lg font-semibold text-ink">
          Qué pasa con {leverage}x
        </h2>
        <div>
          <RiskRuler direction={idea.direction} entry={entry} stop={stop} target={target} liquidationPrice={m.liquidationPrice} atrPct={Number(idea.atr_pct)} />
          <p className="text-xs text-ink-3">Cada marca es un día normal: la moneda se mueve ±{formatPct(Number(idea.atr_pct))} en un día típico.</p>
        </div>
        <ul className="space-y-1.5 text-sm">
          {risk.factors.map((f) => (
            <li key={f.key} className="flex justify-between gap-4 text-ink-2">
              <span>{f.detail}</span>
              <span className="shrink-0 text-ink-3 tabular-nums">+{formatNumber(f.points)}</span>
            </li>
          ))}
          {risk.flags.map((f) => (
            <li key={f.key} className="flex items-start gap-2 font-medium text-risk-4">
              <Alert className="mt-0.5 size-4 shrink-0" />
              <span>{f.detail}</span>
            </li>
          ))}
        </ul>
        {lessons.length > 0 && (
          <div className="space-y-1.5 border-l-2 border-gold pl-3">
            <p className="text-xs font-medium text-gold">Para aprender</p>
            <ul className="space-y-1.5 text-sm text-ink-2">
              {lessons.map((lesson) => (
                <li key={lesson}>{lesson}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <BinanceSteps
        idea={idea}
        leverage={leverage}
        margin={validMargin}
        price={price}
        liquidation={m.liquidationPrice}
        orderType={orderType}
        limitPrice={orderType === "limite" && validLimit ? limitPrice : orderType === "stop" && validStop ? stopTrigger : null}
        expiresHours={expiresHours}
        breakevenAfter={breakevenAfter}
        trail={trail}
        maxDays={holdOn ? maxDays : 0}
        shrinkTarget={holdOn && shrinkOn}
        partial={partial}
      />
    </div>
  );
}
