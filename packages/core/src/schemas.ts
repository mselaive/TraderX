import { z } from "zod";
import { BIASES, DIRECTIONS, HORIZONS } from "./types";

// Formatos que la IA debe devolver. Se validan antes de guardar cualquier cosa.
// La API no admite límites numéricos (mínimo/máximo) en el esquema, así que los
// rangos se describen en texto y se ajustan en el código.

const Bias = z.enum(BIASES);

export const HEADLINE_CATEGORIES = ["regulacion", "flujos", "tecnologia", "seguridad", "macro", "empresas", "mercado"] as const;
export type HeadlineCategory = (typeof HEADLINE_CATEGORIES)[number];

export const MarketRecapSchema = z.object({
  summary: z
    .array(z.string())
    .describe("De 3 a 5 frases cortas en español sobre lo que pasó en el mercado cripto en las últimas 24 horas"),
  regime: z
    .enum(["risk_on", "risk_off", "neutral"])
    .describe("Apetito por riesgo del mercado: risk_on si sube con fuerza, risk_off si hay miedo o caídas"),
  keyEvents: z
    .array(
      z.object({
        title: z.string(),
        when: z.string().describe("Cuándo ocurre, por ejemplo 'hoy 14:30 UTC' o 'esta semana'"),
        impact: z.enum(["alto", "medio", "bajo"]),
      }),
    )
    .describe("Eventos próximos que pueden mover el mercado. Lista vacía si no hay ninguno conocido"),
  headlines: z
    .array(
      z.object({
        title: z.string().describe("Titular en español, en una frase"),
        source: z.string().describe("Medio de donde viene la noticia, tal como aparece en los datos"),
        url: z.string().describe("Enlace de la noticia tal como aparece en los datos, o vacío"),
        summary: z.string().describe("Qué pasó, en 1 o 2 frases en español, con los datos concretos de la noticia"),
        why: z.string().describe("Por qué importa para el mercado o para una moneda, en una frase"),
        sentiment: z.enum(["positiva", "negativa", "neutral"]).describe("Cómo afecta al precio"),
        impact: z.enum(["alto", "medio", "bajo"]).describe("Cuánto puede mover el precio en los próximos días"),
        category: z
          .enum(HEADLINE_CATEGORIES)
          .describe("Tema: regulacion, flujos (ETF e inversión), tecnologia, seguridad (hackeos y estafas), macro, empresas o mercado"),
        symbols: z.array(z.string()).describe("Tickers afectados, por ejemplo BTC o SOL. Vacío si es general"),
      }),
    )
    .describe("Las 3 a 6 noticias más importantes del día, elegidas de los titulares entregados"),
});
export type MarketRecap = z.infer<typeof MarketRecapSchema>;

export const AssetAnalysisSchema = z.object({
  symbol: z.string(),
  technical: z.object({
    bias: Bias,
    confidence: z.number().int().describe("De 0 a 100: qué tan claro es el sesgo técnico"),
    summary: z.string().describe("Máximo 2 frases en español"),
    signals: z.array(z.string()).describe("Señales concretas que respaldan el sesgo, máximo 4"),
    supports: z.array(z.number()).describe("Soportes relevantes, del más cercano al más lejano, máximo 3"),
    resistances: z.array(z.number()).describe("Resistencias relevantes, de la más cercana a la más lejana, máximo 3"),
  }),
  fundamental: z.object({
    bias: Bias,
    confidence: z.number().int().describe("De 0 a 100: qué tan claro es el sesgo fundamental"),
    summary: z.string().describe("Máximo 2 frases en español"),
    catalysts: z.array(z.string()).describe("Qué podría impulsar el precio, máximo 3"),
    risks: z.array(z.string()).describe("Qué podría hundir el precio, máximo 3"),
  }),
  eventRisk: z
    .boolean()
    .describe("true si hay un evento importante en las próximas 24 horas que pueda mover fuerte esta moneda"),
});
export type AssetAnalysis = z.infer<typeof AssetAnalysisSchema>;

export const IdeaDraftSchema = z.object({
  symbol: z.string().describe("Símbolo exacto de la lista analizada, por ejemplo BTCUSDT"),
  direction: z.enum(DIRECTIONS),
  entryLow: z.number(),
  entryHigh: z.number(),
  stop: z.number(),
  target1: z.number(),
  target2: z.number().nullable(),
  leverage: z.number().int().describe("Apalancamiento sugerido, entero entre 1 y el máximo permitido"),
  horizon: z.enum(HORIZONS),
  confidence: z.number().int().describe("De 0 a 100: qué tan convencido estás de la idea"),
  thesis: z.string().describe("Por qué esta operación, en 1 o 2 frases en español"),
  technicalReason: z.string().describe("El argumento técnico, en 1 frase"),
  fundamentalReason: z.string().describe("El argumento fundamental, en 1 frase"),
  invalidation: z.string().describe("Qué tendría que pasar para descartar la idea, en 1 frase"),
});
export type IdeaDraft = z.infer<typeof IdeaDraftSchema>;

export const IdeasResponseSchema = z.object({
  marketNote: z.string().describe("Una frase sobre el contexto general del día para este modo"),
  ideas: z.array(IdeaDraftSchema),
});
export type IdeasResponse = z.infer<typeof IdeasResponseSchema>;
