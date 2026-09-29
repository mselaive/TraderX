import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

// Precios de lista por millón de tokens (entrada / salida y, si difiere del 10 % de la
// entrada, la lectura de caché). Sirven para estimar el costo de cada llamada; la
// factura real está en la consola de Anthropic.
const PRICES: Record<string, { input: number; output: number; cacheRead?: number }> = {
  "claude-haiku-4-5": { input: 1, output: 5 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-fable-5-1": { input: 10, output: 50 },
};
const CACHE_WRITE_MULTIPLIER = 1.25;
const CACHE_READ_MULTIPLIER = 0.1;

// En estos modelos, si un filtro de seguridad rechaza la solicitud, la API la
// reintenta sola con el modelo de respaldo recomendado por Anthropic.
const SERVER_FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-fable-5-1"]);

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AiCallRecord {
  label: string;
  model: string;
  promptVersion: string;
  ok: boolean;
  error: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  latencyMs: number;
  startedAt: string;
}

export class AiError extends Error {
  constructor(
    message: string,
    readonly kind: "refusal" | "max_tokens" | "parse" | "api",
  ) {
    super(message);
    this.name = "AiError";
  }
}

export function estimateCostUsd(
  model: string,
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number },
): number {
  const price = PRICES[model];
  if (!price) return 0;
  const input =
    usage.inputTokens * price.input +
    usage.cacheWriteTokens * price.input * CACHE_WRITE_MULTIPLIER +
    usage.cacheReadTokens * (price.cacheRead ?? price.input * CACHE_READ_MULTIPLIER);
  return (input + usage.outputTokens * price.output) / 1_000_000;
}

function supportsEffort(model: string): boolean {
  return !model.startsWith("claude-haiku-4-5");
}

export interface StructuredRequest<S extends z.ZodType> {
  label: string;
  model: string;
  effort: Effort;
  system: string;
  /** Bloque compartido entre varias llamadas (se guarda en caché para abaratarlas). */
  sharedContext?: string;
  prompt: string;
  schema: S;
  promptVersion: string;
  maxTokens?: number;
}

export class AiClient {
  private readonly client = new Anthropic();
  readonly calls: AiCallRecord[] = [];

  get totalCostUsd(): number {
    return this.calls.reduce((sum, c) => sum + c.costUsd, 0);
  }

  async structured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<z.infer<S>> {
    const startedAt = new Date();
    const record: AiCallRecord = {
      label: req.label,
      model: req.model,
      promptVersion: req.promptVersion,
      ok: false,
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0,
      latencyMs: 0,
      startedAt: startedAt.toISOString(),
    };
    this.calls.push(record);

    const content: Anthropic.Beta.BetaTextBlockParam[] = [];
    if (req.sharedContext) {
      content.push({ type: "text", text: req.sharedContext, cache_control: { type: "ephemeral" } });
    }
    content.push({ type: "text", text: req.prompt });

    try {
      const response = await this.client.beta.messages.parse({
        model: req.model,
        max_tokens: req.maxTokens ?? 16000,
        system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content }],
        output_config: {
          format: betaZodOutputFormat(req.schema),
          ...(supportsEffort(req.model) ? { effort: req.effort } : {}),
        },
        ...(SERVER_FALLBACK_MODELS.has(req.model)
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      });

      record.model = response.model;
      record.inputTokens = response.usage.input_tokens;
      record.outputTokens = response.usage.output_tokens;
      record.cacheReadTokens = response.usage.cache_read_input_tokens ?? 0;
      record.cacheWriteTokens = response.usage.cache_creation_input_tokens ?? 0;
      record.costUsd = estimateCostUsd(response.model, record);

      if (response.stop_reason === "refusal") {
        throw new AiError(`La IA rechazó la solicitud (${response.stop_details?.category ?? "sin categoría"})`, "refusal");
      }
      if (response.stop_reason === "max_tokens") {
        throw new AiError("La respuesta quedó incompleta porque superó el límite de tokens", "max_tokens");
      }
      if (response.parsed_output == null) {
        throw new AiError("La respuesta no vino en el formato esperado", "parse");
      }
      record.ok = true;
      return response.parsed_output as z.infer<S>;
    } catch (error) {
      record.error = error instanceof Error ? error.message : String(error);
      if (error instanceof AiError) throw error;
      if (error instanceof Anthropic.AuthenticationError) {
        throw new AiError("La API key de Anthropic no es válida. Revisa ANTHROPIC_API_KEY en el archivo .env", "api");
      }
      if (error instanceof Anthropic.RateLimitError) {
        throw new AiError("Anthropic limitó la cantidad de solicitudes; intenta de nuevo en unos minutos", "api");
      }
      if (error instanceof Anthropic.APIError) {
        throw new AiError(`Error de la API de Anthropic (${error.status ?? "sin estado"}): ${error.message}`, "api");
      }
      throw error;
    } finally {
      record.latencyMs = Date.now() - startedAt.getTime();
    }
  }
}
