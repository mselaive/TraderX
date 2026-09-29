import { fmt } from "./format";
import { TAKER_FEE_RATE } from "./portfolio";
import type { Direction } from "./types";

// Frenos de seguridad, como las "protections" de freqtrade: después de una mala racha pausan
// las operaciones nuevas un rato, para no operar con rabia. Cada jugador elige si sólo le
// avisan o si le bloquean el botón, y los puede apagar.

export const PROTECTION_MODES = ["avisar", "bloquear"] as const;
export type ProtectionMode = (typeof PROTECTION_MODES)[number];

export interface ProtectionSettings {
  enabled: boolean;
  mode: ProtectionMode;
  /** Racha de stops: esta cantidad de stops dentro de la ventana pausa todo. */
  stopStreak: number;
  stopWindowHours: number;
  /** Cuánto dura una pausa. */
  pauseHours: number;
  /** Caída máxima (% del valor al inicio de la ventana) antes de pausar. */
  maxDrawdownPct: number;
  drawdownWindowDays: number;
  /** Enfriamiento: horas sin volver a una moneda recién cerrada. 0 = apagado. */
  cooldownHours: number;
  /** Moneda perdedora: con esta cantidad de operaciones en la ventana y resultado negativo, se pausa esa moneda. 0 = apagado. */
  losingTradesPerCoin: number;
  /**
   * Máximo de operaciones abiertas a la vez, contando las órdenes límite que esperan su precio
   * (el max_open_trades de freqtrade; la prueba de las estrategias supone 5). 0 = sin límite.
   */
  maxOpenPositions: number;
  /**
   * Riesgo abierto máximo: lo que se perdería si todas las operaciones abiertas de un portafolio
   * (y sus órdenes que esperan) tocaran su stop, en % de ese portafolio (cada uno es una cuenta
   * aparte). Es la regla del 6 % de Alexander Elder: varias pérdidas juntas no pueden hundir la
   * cuenta. 0 = apagado.
   */
  maxOpenRiskPct: number;
}

export const DEFAULT_PROTECTIONS: ProtectionSettings = {
  enabled: true,
  mode: "avisar",
  stopStreak: 3,
  stopWindowHours: 24,
  pauseHours: 24,
  maxDrawdownPct: 15,
  drawdownWindowDays: 7,
  cooldownHours: 4,
  losingTradesPerCoin: 2,
  maxOpenPositions: 5,
  maxOpenRiskPct: 6,
};

/** Límites de cada ajuste: [mínimo, máximo]. */
export const PROTECTION_LIMITS = {
  stopStreak: [2, 10],
  stopWindowHours: [6, 168],
  pauseHours: [1, 168],
  maxDrawdownPct: [5, 60],
  drawdownWindowDays: [1, 30],
  cooldownHours: [0, 72],
  losingTradesPerCoin: [0, 10],
  maxOpenPositions: [0, 20],
  maxOpenRiskPct: [0, 30],
} as const satisfies Record<string, readonly [number, number]>;

/** Lee la configuración guardada (JSON) con valores por defecto y dentro de los límites. */
export function parseProtections(raw: unknown): ProtectionSettings {
  const source = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const settings: ProtectionSettings = { ...DEFAULT_PROTECTIONS };
  if (typeof source.enabled === "boolean") settings.enabled = source.enabled;
  if (source.mode === "avisar" || source.mode === "bloquear") settings.mode = source.mode;
  for (const [key, [min, max]] of Object.entries(PROTECTION_LIMITS) as Array<[keyof typeof PROTECTION_LIMITS, readonly [number, number]]>) {
    const value = Number(source[key]);
    if (source[key] !== undefined && source[key] !== null && Number.isFinite(value)) {
      settings[key] = Math.round(Math.min(max, Math.max(min, value)));
    }
  }
  return settings;
}

export interface ClosedTradeInfo {
  symbol: string;
  /** Cuándo se cerró (ms). */
  closedAt: number;
  reason: string | null;
  pnl: number;
}

export type ProtectionKind = "racha_stops" | "caida" | "enfriamiento" | "moneda_perdedora" | "maximo_abiertas" | "riesgo_abierto";

export interface ProtectionLock {
  kind: ProtectionKind;
  /** Moneda pausada, o null si la pausa es para todas. */
  symbol: string | null;
  /** Hasta cuándo dura (ms), o null si no tiene hora de término (ver untilText). */
  until: number | null;
  /** Cuándo termina, en palabras, si no tiene hora: "hasta que tengas menos de 5 abiertas". */
  untilText?: string;
  title: string;
  detail: string;
}

const HOUR = 3_600_000;

/**
 * Hasta dónde miran hacia atrás los frenos: lo cerrado antes de `now` menos esto ya no puede
 * activar ninguna pausa (sirve para no revisar todo el historial en cada señal de una prueba).
 */
export function protectionLookbackMs(settings: ProtectionSettings): number {
  return (settings.stopWindowHours + settings.pauseHours + settings.cooldownHours + settings.drawdownWindowDays * 24) * HOUR;
}

function isLosingStop(trade: ClosedTradeInfo): boolean {
  return trade.reason === "stop" || trade.reason === "liquidacion" || (trade.reason === "stop_movil" && trade.pnl < 0);
}

const base = (symbol: string) => symbol.replace(/USDT$/, "");

/** Una posición abierta (o una orden que espera su precio) vista por su riesgo. */
export interface RiskItem {
  direction: Direction;
  /** Precio de entrada (el límite, en una orden que espera). */
  entry: number;
  /**
   * Precio de ahora. Si la operación va perdiendo, se cuenta sólo lo que falta hasta el stop (lo ya
   * perdido está en el valor del portafolio y no se cuenta dos veces). Sin él, desde la entrada.
   */
  price?: number | null;
  stop: number | null;
  quantity: number;
  margin: number;
}

/**
 * Lo que se perdería de lo puesto si toca el stop, con la comisión de salida (como en la regla de
 * Elder): desde la entrada, o desde el precio de ahora si la operación ya va perdiendo. Lo ya ganado
 * no cuenta como riesgo: un stop en la entrada (o más allá) no arriesga nada. Sin stop, todo lo que
 * queda de la posición; y nunca más que eso (margen más resultado abierto), lo máximo que se pierde
 * con margen aislado.
 */
export function riskAtStop(item: RiskItem): number {
  const sign = item.direction === "long" ? 1 : -1;
  const now = item.price ?? item.entry;
  const left = Math.max(0, item.margin + sign * (now - item.entry) * item.quantity);
  if (item.stop === null || !(item.stop > 0)) return left;
  const stop = item.stop;
  const lossFrom = (price: number) => sign * (price - stop) * item.quantity + stop * item.quantity * TAKER_FEE_RATE;
  return Math.max(0, Math.min(left, lossFrom(item.entry), lossFrom(now)));
}

/** El riesgo abierto de todo: la suma de lo que se perdería si todo tocara su stop. */
export function openRiskOf(items: readonly RiskItem[]): number {
  return items.reduce((sum, item) => sum + riskAtStop(item), 0);
}

/** Una posición abierta, como viene de la base. */
export interface OpenPositionRisk {
  portfolio_id: string;
  direction: Direction;
  entry_price: number;
  last_price: number | null;
  stop: number | null;
  quantity: number;
  margin: number;
  unrealized_pnl: number;
}

/** Una orden de apertura que espera, como viene de la base. */
export interface PendingOrderRisk {
  portfolio_id: string;
  direction: Direction;
  margin: number | null;
  leverage: number;
  stop: number | null;
  limit_price: number | null;
}

/** El riesgo abierto de un portafolio (cada uno es una cuenta aparte). */
export interface PortfolioHeat {
  portfolioId: string;
  /** Cómo nombrarlo en una frase: "tu portafolio personal" o "la liga Amigos". */
  where: string;
  /** Lo que se perdería si todo tocara el stop, en US$. */
  openRisk: number;
  /** Su valor: efectivo, margen y resultado abierto. */
  equity: number;
  /** El riesgo abierto en % de su valor. */
  pct: number;
}

/**
 * El riesgo abierto de cada portafolio. Una orden límite o stop cuenta como si ya hubiera entrado a
 * su precio; una de mercado que todavía espera a Binance, con todo su margen (no se sabe a qué
 * precio entrará).
 */
export function portfolioHeats(
  portfolios: ReadonlyArray<{ id: string; where: string }>,
  cash: ReadonlyMap<string, number>,
  positions: readonly OpenPositionRisk[],
  orders: readonly PendingOrderRisk[],
): PortfolioHeat[] {
  return portfolios.map(({ id, where }) => {
    const mine = positions.filter((p) => p.portfolio_id === id);
    const equity = (cash.get(id) ?? 0) + mine.reduce((sum, p) => sum + Number(p.margin) + Number(p.unrealized_pnl), 0);
    const positionsRisk = mine.reduce(
      (sum, p) =>
        sum +
        riskAtStop({
          direction: p.direction,
          entry: Number(p.entry_price),
          price: p.last_price === null ? null : Number(p.last_price),
          stop: p.stop === null ? null : Number(p.stop),
          quantity: Number(p.quantity),
          margin: Number(p.margin),
        }),
      0,
    );
    const ordersRisk = orders
      .filter((o) => o.portfolio_id === id && o.margin !== null)
      .reduce((sum, o) => {
        const margin = Number(o.margin);
        if (o.limit_price === null) return sum + margin;
        const entry = Number(o.limit_price);
        return sum + riskAtStop({ direction: o.direction, entry, stop: o.stop === null ? null : Number(o.stop), quantity: (margin * o.leverage) / entry, margin });
      }, 0);
    const openRisk = positionsRisk + ordersRisk;
    return { portfolioId: id, where, openRisk, equity, pct: equity > 0 ? (openRisk / equity) * 100 : 0 };
  });
}

/** El portafolio con más riesgo abierto en % de su valor (null si ninguno tiene valor). */
export function worstHeat(heats: readonly PortfolioHeat[]): PortfolioHeat | null {
  return heats.reduce<PortfolioHeat | null>((worst, heat) => (heat.equity > 0 && (worst === null || heat.pct > worst.pct) ? heat : worst), null);
}

/**
 * Pausas activas en este momento según el historial de operaciones cerradas del jugador
 * (de todos sus portafolios), el valor actual de su portafolio, cuántas operaciones tiene
 * abiertas (contando las órdenes que esperan su precio) y el riesgo abierto del portafolio que
 * más tiene (ver portfolioHeats y worstHeat).
 */
export function activeProtections(
  trades: readonly ClosedTradeInfo[],
  now: number,
  settings: ProtectionSettings,
  equityNow: number,
  openPositions = 0,
  heat: Pick<PortfolioHeat, "pct" | "where"> | null = null,
): ProtectionLock[] {
  if (!settings.enabled) return [];
  const locks: ProtectionLock[] = [];
  const sorted = [...trades].sort((a, b) => a.closedAt - b.closedAt);
  const pause = settings.pauseHours * HOUR;

  // Racha de stops: N stops dentro de la ventana, en cualquier momento reciente.
  const stops = sorted.filter(isLosingStop).map((t) => t.closedAt);
  let streakUntil = 0;
  let first = 0;
  for (let k = 0; k < stops.length; k++) {
    while (stops[k]! - stops[first]! > settings.stopWindowHours * HOUR) first++;
    if (k - first + 1 >= settings.stopStreak) streakUntil = Math.max(streakUntil, stops[k]! + pause);
  }
  if (streakUntil > now) {
    locks.push({
      kind: "racha_stops",
      symbol: null,
      until: streakUntil,
      title: "Pausa por racha de stops",
      detail: `Tocaste el stop ${settings.stopStreak} veces en menos de ${settings.stopWindowHours} horas. Después de una racha así es fácil operar con rabia: mejor parar un rato.`,
    });
  }

  // Caída máxima: la peor caída de lo cerrado dentro de la ventana, contra el valor al inicio de ella.
  const windowStart = now - settings.drawdownWindowDays * 24 * HOUR;
  const recent = sorted.filter((t) => t.closedAt >= windowStart);
  const startEquity = equityNow - recent.reduce((sum, t) => sum + t.pnl, 0);
  if (recent.length > 0 && startEquity > 0) {
    let cumulative = 0;
    let peak = 0;
    let worst = 0;
    let breachAt = 0;
    for (const trade of recent) {
      cumulative += trade.pnl;
      peak = Math.max(peak, cumulative);
      const drawdown = ((peak - cumulative) / (startEquity + peak)) * 100;
      worst = Math.max(worst, drawdown);
      if (drawdown >= settings.maxDrawdownPct) breachAt = trade.closedAt;
    }
    if (breachAt > 0 && breachAt + pause > now) {
      locks.push({
        kind: "caida",
        symbol: null,
        until: breachAt + pause,
        title: "Pausa por caída",
        detail: `Tu portafolio cayó ${fmt(worst)}% en ${settings.drawdownWindowDays} días (tu límite es ${settings.maxDrawdownPct}%). Revisa qué salió mal antes de seguir.`,
      });
    }
  }

  // Por moneda: enfriamiento después de cerrar y pausa si viene perdiendo.
  const bySymbol = new Map<string, ClosedTradeInfo[]>();
  for (const trade of sorted) bySymbol.set(trade.symbol, [...(bySymbol.get(trade.symbol) ?? []), trade]);
  for (const [symbol, list] of bySymbol) {
    const last = list.at(-1)!;
    const inWindow = list.filter((t) => t.closedAt >= windowStart);
    const losing = inWindow.reduce((sum, t) => sum + t.pnl, 0) < 0;
    if (settings.losingTradesPerCoin > 0 && inWindow.length >= settings.losingTradesPerCoin && losing && last.closedAt + pause > now) {
      locks.push({
        kind: "moneda_perdedora",
        symbol,
        until: last.closedAt + pause,
        title: `${base(symbol)} en pausa`,
        detail: `Tus últimas ${inWindow.length} operaciones en ${base(symbol)} de estos ${settings.drawdownWindowDays} días suman pérdida. A veces una moneda no se deja: cambia de moneda un rato.`,
      });
    } else if (settings.cooldownHours > 0 && last.closedAt + settings.cooldownHours * HOUR > now) {
      locks.push({
        kind: "enfriamiento",
        symbol,
        until: last.closedAt + settings.cooldownHours * HOUR,
        title: `Enfriamiento en ${base(symbol)}`,
        detail: `Cerraste ${base(symbol)} hace poco. Espera ${settings.cooldownHours} horas antes de volver a entrar, para decidir con la cabeza fría.`,
      });
    }
  }

  // Máximo de operaciones abiertas: no tiene hora de término, dura hasta que queden menos abiertas.
  if (settings.maxOpenPositions > 0 && openPositions >= settings.maxOpenPositions) {
    locks.push({
      kind: "maximo_abiertas",
      symbol: null,
      until: null,
      untilText: `hasta que tengas menos de ${settings.maxOpenPositions} abiertas (contando las órdenes que esperan)`,
      title: "Máximo de operaciones abiertas",
      detail: `Tienes ${openPositions} ${openPositions === 1 ? "operación abierta" : "operaciones abiertas"} (contando las órdenes que esperan su precio) y tu máximo es ${settings.maxOpenPositions}. Con muchas a la vez, un mal día del mercado te pega en todas.`,
    });
  }

  // Riesgo abierto (en el portafolio que más tiene): tampoco tiene hora, dura hasta que baje (al
  // cerrar o al mover stops a la entrada).
  if (settings.maxOpenRiskPct > 0 && heat && heat.pct >= settings.maxOpenRiskPct) {
    locks.push({
      kind: "riesgo_abierto",
      symbol: null,
      until: null,
      untilText: `hasta que baje del ${settings.maxOpenRiskPct}% (al cerrar operaciones o subir sus stops a la entrada)`,
      title: `Riesgo abierto al máximo en ${heat.where}`,
      detail: `Si todo lo abierto en ${heat.where} tocara el stop ahora, perderías ${fmt(heat.pct)}% de ese portafolio (sin contar lo ya ganado) y tu máximo es ${settings.maxOpenRiskPct}%. Es la regla del 6 % de Alexander Elder: varias pérdidas juntas no pueden hundir la cuenta. Vale para ese portafolio: en los otros puedes operar.`,
    });
  }

  const end = (lock: ProtectionLock) => lock.until ?? Number.MAX_SAFE_INTEGER;
  return locks.sort((a, b) => end(b) - end(a));
}

/** Las pausas que afectan a una moneda: las generales y las de esa moneda. */
export function locksFor(symbol: string, locks: readonly ProtectionLock[]): ProtectionLock[] {
  return locks.filter((lock) => lock.symbol === null || lock.symbol === symbol);
}
