import { Resvg } from "@resvg/resvg-js";
import { fmtPrice, type Direction } from "@tradex/core";

// Gráfico de una operación para Telegram: el precio desde que se abrió contra la entrada,
// el objetivo, el stop y la liquidación, con la distancia de cada nivel al precio actual.
// Se dibuja como SVG (los mismos colores que la web) y se convierte a PNG.

// Pensado para el celular: Telegram muestra la foto a unos 330 px de ancho, así que las letras van grandes.
const W = 900;
const H = 600;
const PLOT = { left: 32, right: 530, top: 134, bottom: 520 };
/** Separación mínima entre rótulos de la derecha. */
const LABEL_GAP = 36;
/** Dónde empiezan los rótulos de la derecha y cuánto ocupa la columna de % al borde. */
const LABEL_X = PLOT.right + 20;
const PCT_COLUMN = 80;
const COLORS = {
  board: "#0b0e11",
  panel: "#15181d",
  rule: "#23272e",
  ink: "#eaecef",
  ink2: "#a1a8b3",
  ink3: "#6b7380",
  gold: "#f5b82e",
  bull: "#2ebd85",
  bear: "#ef4b5f",
  liq: "#c43a4c",
};
const FONT = "Segoe UI, Arial, DejaVu Sans, Liberation Sans, sans-serif";

export interface PricePoint {
  t: number;
  price: number;
}

export interface PositionChartInput {
  symbol: string;
  direction: Direction;
  leverage: number;
  entry: number;
  stop: number | null;
  /** Si el stop ya se movió (a la entrada o siguiendo al precio), se rotula distinto. */
  stopMoved?: boolean;
  /** El objetivo se acercó con el tiempo. */
  targetMoved?: boolean;
  target: number | null;
  liquidation: number | null;
  prices: PricePoint[];
  openedAt: number;
  closedAt: number | null;
  closePrice: number | null;
  /** Resultado en US$ y como % del margen. */
  pnl: number;
  pnlPct: number;
  status: "abierta" | "cerrada" | "liquidada";
  statusLabel: string;
  timeZone: string;
}

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const price = fmtPrice;

function signed(value: number, digits = 2): string {
  const text = new Intl.NumberFormat("es", { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: "always" }).format(Math.abs(value));
  return `${value >= 0 ? "+" : "−"}${text}`;
}

function pctFrom(from: number, to: number): string {
  return `${signed(((to - from) / from) * 100, 1)}%`;
}

/** Ancho aproximado de un rótulo en negrita (la mitad del tamaño de letra por carácter, un poco más). */
const labelWidth = (text: string, size: number) => text.length * size * 0.54;

export function positionChartSvg(input: PositionChartInput): string {
  const points = input.prices.filter((p) => Number.isFinite(p.price) && p.price > 0);
  // Cerrada: la línea termina en el precio de cierre (no en la última vela, que puede ser otra).
  if (input.status !== "abierta" && input.closePrice !== null && input.closedAt !== null) {
    while (points.length > 0 && points.at(-1)!.t >= input.closedAt) points.pop();
    points.push({ t: input.closedAt, price: input.closePrice });
  }
  const now = points.at(-1)?.price ?? input.entry;
  const levels: Array<{ key: string; value: number; label: string; color: string }> = [
    { key: "entry", value: input.entry, label: `Entrada ${price(input.entry)}`, color: COLORS.gold },
  ];
  if (input.target !== null) {
    levels.push({ key: "target", value: input.target, label: `${input.targetMoved ? "Objetivo acercado" : "Objetivo"} ${price(input.target)}`, color: COLORS.bull });
  }
  if (input.stop !== null) {
    levels.push({ key: "stop", value: input.stop, label: `${input.stopMoved ? "Stop movido" : "Stop"} ${price(input.stop)}`, color: COLORS.bear });
  }

  const core = [...points.map((p) => p.price), ...levels.map((l) => l.value)];
  let low = Math.min(...core);
  let high = Math.max(...core);
  const span = high - low || now * 0.02;
  const liqInside = input.liquidation !== null && input.liquidation > low - span * 0.7 && input.liquidation < high + span * 0.7;
  if (liqInside) {
    levels.push({ key: "liq", value: input.liquidation!, label: `Liquidación ${price(input.liquidation!)}`, color: COLORS.liq });
    low = Math.min(low, input.liquidation!);
    high = Math.max(high, input.liquidation!);
  }
  const pad = (high - low) * 0.08 || now * 0.01;
  low -= pad;
  high += pad;

  const t0 = Math.min(points[0]?.t ?? input.openedAt, input.openedAt);
  const t1 = Math.max(points.at(-1)?.t ?? Date.now(), input.closedAt ?? 0);
  const x = (t: number) => PLOT.left + ((t - t0) / Math.max(1, t1 - t0)) * (PLOT.right - PLOT.left);
  const y = (v: number) => PLOT.top + (1 - (v - low) / (high - low)) * (PLOT.bottom - PLOT.top);

  // Rótulos a la derecha, separados para que no se encimen.
  const rows = [...levels.map((l) => ({ ...l, ly: y(l.value) })), { key: "now", value: now, label: "", color: "", ly: y(now) }].sort(
    (a, b) => a.ly - b.ly,
  );
  for (let i = 1; i < rows.length; i++) if (rows[i]!.ly - rows[i - 1]!.ly < LABEL_GAP) rows[i]!.ly = rows[i - 1]!.ly + LABEL_GAP;
  const labelY = new Map(rows.map((r) => [r.key, r.ly]));

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.t).toFixed(1)} ${y(p.price).toFixed(1)}`).join(" ");
  const up = input.pnl >= 0;
  const long = input.direction === "long";
  const time = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: input.timeZone });
  const base = input.symbol.replace(/USDT$/, "");
  // Ancho aproximado del título en negrita a 40 px (letras 27 px, números 23, la barra 15): la etiqueta Long/Short va después.
  const titleWidth = [...`${base}/USDT`].reduce((sum, ch) => sum + (ch === "/" ? 15 : /\d/.test(ch) ? 23 : 27), 0);
  const badgeX = 36 + titleWidth + 18;

  const levelLines = levels
    .map(
      (l) => `
    <line x1="${PLOT.left}" x2="${PLOT.right}" y1="${y(l.value).toFixed(1)}" y2="${y(l.value).toFixed(1)}" stroke="${l.color}" stroke-width="2" ${l.key === "entry" ? 'stroke-dasharray="8 6"' : ""}/>
    <line x1="${PLOT.right}" x2="${PLOT.right + 14}" y1="${y(l.value).toFixed(1)}" y2="${labelY.get(l.key)!.toFixed(1)}" stroke="${l.color}" stroke-width="1.5"/>
    <text x="${LABEL_X}" y="${(labelY.get(l.key)! + 8).toFixed(1)}" font-size="25" font-weight="600" fill="${l.color}">${esc(l.label)}</text>${
      // Si el rótulo es largo, la distancia no cabe al lado: ya va en el texto del mensaje.
      LABEL_X + labelWidth(l.label, 25) < W - 24 - PCT_COLUMN
        ? `
    <text x="${W - 24}" y="${(labelY.get(l.key)! + 8).toFixed(1)}" font-size="21" fill="${COLORS.ink3}" text-anchor="end">${pctFrom(now, l.value)}</text>`
        : ""
    }`,
    )
    .join("");

  const closedMarker =
    input.closedAt !== null && input.closePrice !== null
      ? `<circle cx="${x(input.closedAt).toFixed(1)}" cy="${y(input.closePrice).toFixed(1)}" r="9" fill="${up ? COLORS.bull : COLORS.bear}" stroke="${COLORS.board}" stroke-width="3"/>`
      : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
  <rect width="${W}" height="${H}" fill="${COLORS.board}"/>
  <rect x="12" y="12" width="${W - 24}" height="${H - 24}" rx="18" fill="${COLORS.panel}" stroke="${COLORS.rule}"/>
  <text x="36" y="72" font-size="40" font-weight="700" fill="${COLORS.ink}">${esc(base)}/USDT</text>
  <rect x="${badgeX}" y="40" width="${long ? 96 : 108}" height="40" rx="7" fill="${long ? COLORS.bull : COLORS.bear}" fill-opacity="0.16"/>
  <text x="${badgeX + 15}" y="68" font-size="23" font-weight="700" fill="${long ? COLORS.bull : COLORS.bear}">${long ? "Long" : "Short"}</text>
  <text x="${badgeX + (long ? 110 : 122)}" y="70" font-size="28" font-weight="700" fill="${COLORS.gold}">${input.leverage}x</text>
  <text x="36" y="110" font-size="21" fill="${COLORS.ink2}">${esc(input.statusLabel)} · abierta el ${esc(time.format(input.openedAt))}</text>
  <text x="${W - 36}" y="72" font-size="38" font-weight="700" fill="${up ? COLORS.bull : COLORS.bear}" text-anchor="end">${signed(input.pnl)} US$</text>
  <text x="${W - 36}" y="110" font-size="21" fill="${COLORS.ink2}" text-anchor="end">${signed(input.pnlPct, 1)}% del margen</text>
  ${[0.25, 0.5, 0.75].map((f) => `<line x1="${PLOT.left}" x2="${PLOT.right}" y1="${(PLOT.top + f * (PLOT.bottom - PLOT.top)).toFixed(1)}" y2="${(PLOT.top + f * (PLOT.bottom - PLOT.top)).toFixed(1)}" stroke="${COLORS.rule}" stroke-width="1"/>`).join("")}
  ${levelLines}
  <line x1="${x(input.openedAt).toFixed(1)}" x2="${x(input.openedAt).toFixed(1)}" y1="${PLOT.top}" y2="${PLOT.bottom}" stroke="${COLORS.gold}" stroke-opacity="0.5" stroke-width="1.5" stroke-dasharray="4 5"/>
  <path d="${line}" fill="none" stroke="${COLORS.ink}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
  ${closedMarker}
  ${closedMarker ? "" : `<circle cx="${x(points.at(-1)?.t ?? t1).toFixed(1)}" cy="${y(now).toFixed(1)}" r="7" fill="${COLORS.ink}" stroke="${COLORS.panel}" stroke-width="3"/>`}
  <line x1="${PLOT.right}" x2="${PLOT.right + 14}" y1="${y(now).toFixed(1)}" y2="${labelY.get("now")!.toFixed(1)}" stroke="${COLORS.ink3}" stroke-width="1.5"/>
  <text x="${LABEL_X}" y="${(labelY.get("now")! + 8).toFixed(1)}" font-size="25" font-weight="700" fill="${COLORS.ink}">${input.status === "abierta" ? "Ahora" : "Cierre"} ${esc(price(now))}</text>
  <text x="36" y="${H - 30}" font-size="19" fill="${COLORS.ink3}">${
    input.liquidation !== null && !liqInside ? esc(`Liquidación en ${price(input.liquidation)} (${pctFrom(now, input.liquidation)}), fuera del gráfico · `) : ""
  }Tradex · dinero simulado</text>
</svg>`;
}

export function renderPng(svg: string): Uint8Array {
  return new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: "Arial" }, fitTo: { mode: "width", value: W } }).render().asPng();
}
