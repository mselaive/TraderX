import type { Direction, RiskLevel } from "@tradex/core";
import type { ReactNode } from "react";
import { CoinIcon } from "@/components/coin-icon";
import { DirectionBadge, LogoMark, RiskMeter, cn } from "@/components/ui";

// El panel de Tradex dentro de un teléfono de verdad: marco de titanio, isla, barra de
// estado, botones laterales y menú inferior. Los datos son de ejemplo; los logos vienen
// de la última foto del mercado.

const IDEAS: Array<{ base: string; direction: Direction; leverage: number; level: RiskLevel; change: string; up: boolean }> = [
  { base: "BTC", direction: "long", leverage: 2, level: "conservadora", change: "+1,24%", up: true },
  { base: "SOL", direction: "long", leverage: 2, level: "moderada", change: "+2,05%", up: true },
  { base: "DOGE", direction: "short", leverage: 1, level: "moderada", change: "−0,85%", up: false },
];

// Velas de ejemplo (apertura, cierre, máximo, mínimo) para la mini gráfica animada.
const CANDLES = [
  [40, 46, 49, 37],
  [46, 43, 48, 40],
  [43, 51, 53, 42],
  [51, 49, 55, 47],
  [49, 57, 59, 48],
  [57, 55, 60, 52],
  [55, 62, 64, 54],
  [62, 60, 65, 57],
  [60, 67, 70, 59],
  [67, 64, 69, 62],
  [64, 72, 74, 63],
  [72, 76, 78, 70],
];

function MiniCandles() {
  const low = 35;
  const high = 80;
  const y = (v: number) => 62 - ((v - low) / (high - low)) * 58;
  return (
    <svg viewBox="0 0 170 66" className="h-16 w-full" aria-hidden>
      {[16, 38, 60].map((gy) => (
        <line key={gy} x1={0} x2={170} y1={gy} y2={gy} className="stroke-rule" strokeWidth={1} />
      ))}
      {CANDLES.map(([open, close, max, min], i) => {
        const up = close! >= open!;
        const x = 8 + i * 14;
        return (
          <g key={x} className={up ? "text-bull" : "text-bear"}>
            <line x1={x} x2={x} y1={y(max!)} y2={y(min!)} stroke="currentColor" strokeWidth={1} />
            <rect
              x={x - 3.5}
              y={y(Math.max(open!, close!))}
              width={7}
              height={Math.max(2, Math.abs(y(open!) - y(close!)))}
              rx={1}
              fill="currentColor"
              className="animate-candle"
              style={{ animationDelay: `${500 + i * 80}ms` }}
            />
          </g>
        );
      })}
    </svg>
  );
}

function StatusBar() {
  return (
    <div className="relative flex h-11 shrink-0 items-center justify-between px-7 text-[13px] font-semibold text-ink">
      <span className="tabular-nums">9:41</span>
      {/* Isla dinámica */}
      <span className="absolute top-2.5 left-1/2 h-[26px] w-[92px] -translate-x-1/2 rounded-full bg-black" />
      <span className="flex items-center gap-1.5">
        <svg viewBox="0 0 18 12" className="h-3 w-[18px]" fill="currentColor">
          <rect x="0" y="8" width="3" height="4" rx="1" />
          <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
          <rect x="10" y="3" width="3" height="9" rx="1" />
          <rect x="15" y="0" width="3" height="12" rx="1" />
        </svg>
        <svg viewBox="0 0 16 12" className="h-3 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M1.5 4.2a9.5 9.5 0 0 1 13 0M4 6.9a5.8 5.8 0 0 1 8 0" />
          <circle cx="8" cy="9.8" r="1.3" fill="currentColor" stroke="none" />
        </svg>
        <span className="flex items-center gap-0.5">
          <span className="relative h-[11px] w-[22px] rounded-[3px] border border-ink/50 p-[1.5px]">
            <span className="block h-full w-[78%] rounded-[1.5px] bg-ink" />
          </span>
          <span className="h-1 w-[1.5px] rounded-r bg-ink/50" />
        </span>
      </span>
    </div>
  );
}

function TabIcon({ children, label, active }: { children: ReactNode; label: string; active?: boolean }) {
  return (
    <span className={cn("flex flex-col items-center gap-1 text-[10px]", active ? "text-gold" : "text-ink-3")}>
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
      {label}
    </span>
  );
}

export function PhoneMockup({ images }: { images: Map<string, string | null> }) {
  return (
    <div className="relative mx-auto w-[18.5rem] sm:w-[20.5rem]" aria-hidden>
      {/* Botones laterales */}
      <span className="absolute top-[18%] -left-[3px] h-7 w-[3px] rounded-l-sm bg-[#2b3038]" />
      <span className="absolute top-[26%] -left-[3px] h-12 w-[3px] rounded-l-sm bg-[#2b3038]" />
      <span className="absolute top-[35%] -left-[3px] h-12 w-[3px] rounded-l-sm bg-[#2b3038]" />
      <span className="absolute top-[28%] -right-[3px] h-20 w-[3px] rounded-r-sm bg-[#2b3038]" />

      {/* Marco de titanio, borde negro y pantalla */}
      <div className="aspect-[9/19.5] rounded-[3.3rem] bg-linear-to-b from-[#454b55] via-[#22262c] to-[#353a42] p-[3px] shadow-[0_50px_120px_-40px_rgb(245_184_46/0.45),0_30px_60px_-30px_rgb(0_0_0/0.9)]">
        <div className="h-full rounded-[3.15rem] bg-black p-[9px]">
          <div className="relative flex h-full flex-col overflow-hidden rounded-[2.6rem] bg-board">
            <StatusBar />

            {/* Aviso que baja desde arriba, como una notificación real */}
            <div className="animate-toast absolute top-12 right-3 left-3 z-10 flex items-center gap-2.5 rounded-2xl border border-rule-strong bg-raised/95 px-3 py-2 shadow-xl backdrop-blur">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-gold text-gold-ink">
                <svg viewBox="0 0 20 20" className="size-4" fill="currentColor">
                  <rect x="3" y="10" width="3" height="6" rx="0.6" />
                  <rect x="8.5" y="6" width="3" height="10" rx="0.6" />
                  <rect x="14" y="3" width="3" height="9" rx="0.6" />
                </svg>
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block text-[11px] font-semibold text-ink">BTC tocó tu objetivo</span>
                <span className="block text-[10px] text-ink-2">Cerrada con +86,40 US$</span>
              </span>
              <span className="ml-auto text-[10px] text-ink-3">ahora</span>
            </div>

            <div className="flex items-center justify-between px-5 pt-1 pb-3">
              <LogoMark className="text-sm" />
              <svg viewBox="0 0 24 24" className="size-5 text-ink-2" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
                <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" />
              </svg>
            </div>

            <div className="flex-1 space-y-3 overflow-hidden px-4">
              <div className="animate-fade-up rounded-2xl border border-rule bg-panel p-3.5 [animation-delay:250ms]">
                <p className="text-[11px] text-ink-3">Tu balance</p>
                <div className="flex items-baseline justify-between">
                  <p className="text-xl font-semibold text-ink">10.482,30 US$</p>
                  <p className="text-[11px] font-semibold text-bull">+4,82%</p>
                </div>
                <MiniCandles />
              </div>

              <div className="animate-fade-up grid grid-cols-3 gap-2 [animation-delay:400ms]">
                {["Operaciones", "Noticias", "Ligas"].map((label) => (
                  <span key={label} className="rounded-xl border border-rule bg-panel py-2 text-center text-[10px] font-medium text-ink-2">
                    {label}
                  </span>
                ))}
              </div>

              <div className="animate-fade-up rounded-2xl border border-rule bg-panel [animation-delay:550ms]">
                <p className="flex items-center justify-between border-b border-rule px-3.5 py-2.5 text-[11px] font-semibold text-ink">
                  Operaciones de hoy
                  <span className="font-normal text-ink-3">Ver todas</span>
                </p>
                <ul>
                  {IDEAS.map((idea, i) => (
                    <li
                      key={idea.base}
                      className="animate-fade-up flex items-center justify-between gap-2 border-b border-rule px-3.5 py-2.5 last:border-b-0"
                      style={{ animationDelay: `${750 + i * 140}ms` }}
                    >
                      <span className="flex items-center gap-2">
                        <CoinIcon symbol={`${idea.base}USDT`} image={images.get(idea.base)} size={20} />
                        <span className="text-xs font-semibold text-ink">{idea.base}</span>
                        <DirectionBadge direction={idea.direction} className="px-1 py-0 text-[10px]" />
                      </span>
                      <span className="flex flex-col items-end gap-1">
                        <span className={cn("text-[10px] font-medium", idea.up ? "text-bull" : "text-bear")}>{idea.change}</span>
                        <RiskMeter level={idea.level} showLabel={false} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="animate-fade-up rounded-2xl border border-rule bg-panel p-3.5 [animation-delay:1200ms]">
                <p className="text-[10px] font-medium text-bull">● Positiva · Alto impacto</p>
                <p className="mt-1 text-[11px] leading-snug font-semibold text-ink">
                  Los ETF de bitcoin suman su mayor entrada semanal desde octubre
                </p>
              </div>
            </div>

            {/* Menú inferior y barra de inicio */}
            <div className="shrink-0 border-t border-rule bg-panel/95 px-4 pt-2.5 pb-2">
              <div className="flex justify-between">
                <TabIcon label="Inicio" active>
                  <path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" />
                </TabIcon>
                <TabIcon label="Mercados">
                  <path d="M4 19V9M10 19V5M16 19v-8M22 19H2" />
                </TabIcon>
                <TabIcon label="Operar">
                  <path d="M7 4v16M17 4v16M3 8h8M13 16h8" />
                </TabIcon>
                <TabIcon label="Noticias">
                  <path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5" />
                </TabIcon>
                <TabIcon label="Cuenta">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 21a8 8 0 0 1 16 0" />
                </TabIcon>
              </div>
              <span className="mx-auto mt-2.5 block h-1 w-28 rounded-full bg-ink/70" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
