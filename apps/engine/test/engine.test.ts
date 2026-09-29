import { describe, expect, it } from "vitest";
import { validateIdeaGeometry, type AssetAnalysis, type IdeaDraft, type TechnicalSnapshot } from "@tradex/core";
import { ruleIdea } from "../src/pipeline/rules";
import { newsForAsset, parseRss, type NewsItem } from "../src/market/news";
import { interestScore, selectForAnalysis } from "../src/market/universe";
import { buildModeBriefing, type AnalyzedAsset } from "../src/pipeline/ideas";
import type { AssetSnapshot } from "../src/market/snapshot";

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <item>
    <title><![CDATA[Bitcoin ETF inflows hit a record]]></title>
    <link>https://example.com/a</link>
    <pubDate>Sat, 27 Sep 2026 10:00:00 GMT</pubDate>
    <description><![CDATA[<p>Big <b>inflows</b> today.</p>]]></description>
    <media:content url="https://example.com/a.jpg" medium="image" />
  </item>
  <item>
    <title>Solana upgrade goes live</title>
    <link>https://example.com/b</link>
    <pubDate>Sat, 27 Sep 2026 09:00:00 GMT</pubDate>
  </item>
  <item><title>Sin fecha</title></item>
</channel></rss>`;

function news(title: string): NewsItem {
  return { source: "Test", title, url: "", publishedAt: "2026-09-27T00:00:00.000Z", summary: "", image: null };
}

describe("noticias", () => {
  it("lee un feed RSS y limpia el HTML", () => {
    const items = parseRss(RSS, "Test");
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      title: "Bitcoin ETF inflows hit a record",
      summary: "Big inflows today.",
      image: "https://example.com/a.jpg",
    });
    expect(items[1]!.image).toBeNull();
  });

  it("asocia noticias a monedas por nombre o ticker sin confundir palabras comunes", () => {
    const items = [
      news("Bitcoin breaks resistance"),
      news("A stellar quarter for tech stocks"),
      news("Stellar partners with a bank"),
      news("SUI jumps 10% after listing"),
      news("Traders show optimism about rate cuts"),
    ];
    expect(newsForAsset("BTC", items).map((n) => n.title)).toEqual(["Bitcoin breaks resistance"]);
    expect(newsForAsset("XLM", items).map((n) => n.title)).toEqual(["Stellar partners with a bank"]);
    expect(newsForAsset("SUI", items)).toHaveLength(1);
    expect(newsForAsset("OP", items)).toHaveLength(0);
  });
});

function snapshot(overrides: Partial<TechnicalSnapshot> = {}): TechnicalSnapshot {
  return {
    price: 100,
    change1Pct: 0,
    change7Pct: 5,
    change30Pct: 10,
    ema20: 98,
    ema50: 95,
    ema200: 90,
    rsi14: 55,
    macd: 0,
    macdSignal: 0,
    macdHistogram: 0,
    atr14: 3,
    atrPct: 3,
    bbWidthPct: 10,
    volumeRatio: 1,
    high20: 110,
    low20: 90,
    distToHigh20Pct: 10,
    distToLow20Pct: 10,
    trend: "alcista",
    candles: 200,
    ...overrides,
  };
}

describe("filtro de monedas", () => {
  it("premia rupturas y volumen inusual", () => {
    const quiet = interestScore({ rank: 5, universeSize: 30, daily: snapshot(), fundingRate: 0.0001 });
    const breakout = interestScore({
      rank: 5,
      universeSize: 30,
      daily: snapshot({ distToHigh20Pct: 0.5, volumeRatio: 2.5 }),
      fundingRate: 0.0001,
    });
    expect(breakout).toBeGreaterThan(quiet);
  });

  it("siempre incluye las monedas grandes y completa con las más interesantes", () => {
    const candidates = [
      { symbol: "BTCUSDT", interest: 1 },
      { symbol: "ETHUSDT", interest: 2 },
      { symbol: "SOLUSDT", interest: 3 },
      { symbol: "AAAUSDT", interest: 90 },
      { symbol: "BBBUSDT", interest: 80 },
      { symbol: "CCCUSDT", interest: 10 },
    ];
    const selected = selectForAnalysis(candidates, 5).map((c) => c.symbol);
    expect(selected).toEqual(["BTCUSDT", "ETHUSDT", "AAAUSDT", "BBBUSDT", "CCCUSDT"]);
  });

  it("las monedas con señal de una estrategia se analizan siempre, aunque tengan poco interés", () => {
    const candidates = [
      { symbol: "BTCUSDT", interest: 5 },
      { symbol: "ETHUSDT", interest: 4 },
      { symbol: "AAAUSDT", interest: 90 },
      { symbol: "BBBUSDT", interest: 80 },
      { symbol: "ZZZUSDT", interest: 1 },
    ];
    const selected = selectForAnalysis(candidates, 4, new Set(["ZZZUSDT"])).map((c) => c.symbol);
    expect(selected).toEqual(["BTCUSDT", "ETHUSDT", "ZZZUSDT", "AAAUSDT"]);
  });
});

function analyzed(symbol: string, price: number, atrPct: number): AnalyzedAsset {
  const asset = {
    symbol,
    baseAsset: symbol.replace("USDT", ""),
    rank: 1,
    lastPrice: price,
    change24hPct: 0,
    quoteVolume24h: 1e9,
    onboardDate: null,
    deliveryDate: null,
    interest: 10,
    name: null,
    image: null,
    marketCapUsd: null,
    closes30: [],
    spark24h: [],
    daily: snapshot({ price, atrPct }),
    h4: null,
    derivatives: { markPrice: price, fundingRate: 0.0001, openInterestChange7dPct: 5, longShortRatio: 1.2 },
    news: [],
  } satisfies AssetSnapshot;
  const analysis: AssetAnalysis = {
    symbol,
    technical: { bias: "alcista", confidence: 70, summary: "", signals: [], supports: [], resistances: [] },
    fundamental: { bias: "bajista", confidence: 70, summary: "", catalysts: [], risks: [] },
    eventRisk: false,
  };
  return { asset, analysis };
}

function draft(overrides: Partial<IdeaDraft>): IdeaDraft {
  return {
    symbol: "BTCUSDT",
    direction: "long",
    entryLow: 99,
    entryHigh: 101,
    stop: 95,
    target1: 110,
    target2: null,
    leverage: 3,
    horizon: "swing",
    confidence: 65,
    thesis: "",
    technicalReason: "",
    fundamentalReason: "",
    invalidation: "",
    ...overrides,
  };
}

describe("briefing por reglas", () => {
  it("arma ideas válidas a favor de la tendencia y descarta las laterales", () => {
    const up = analyzed("BTCUSDT", 100, 3).asset;
    const down = { ...up, daily: snapshot({ trend: "bajista", rsi14: 45 }) };
    const flat = { ...up, daily: snapshot({ trend: "lateral" }) };
    const long = ruleIdea(up)!;
    const short = ruleIdea(down)!;
    expect(long.direction).toBe("long");
    expect(short.direction).toBe("short");
    expect(validateIdeaGeometry(long)).toEqual([]);
    expect(validateIdeaGeometry(short)).toEqual([]);
    expect(ruleIdea(flat)).toBeNull();
    expect(ruleIdea({ ...up, daily: snapshot({ rsi14: 80 }) })).toBeNull();
  });
});

describe("armado del briefing", () => {
  const bySymbol = new Map([["BTCUSDT", analyzed("BTCUSDT", 100, 3)]]);

  it("descarta ideas inválidas y limita el apalancamiento", () => {
    const briefing = buildModeBriefing(
      "hibrido",
      "nota",
      [
        draft({ leverage: 25 }),
        draft({ symbol: "XYZUSDT" }),
        draft({ stop: 105 }),
        draft({ entryLow: 150, entryHigh: 151, stop: 140, target1: 170 }),
      ],
      bySymbol,
      10,
    );
    expect(briefing.ideas).toHaveLength(1);
    expect(briefing.ideas[0]!.leverage).toBe(10);
    expect(briefing.ideas[0]!.suggestedLeverage).toBe(25);
    expect(briefing.rejected).toHaveLength(3);
  });

  it("calcula el riesgo con código y detecta el conflicto entre analistas", () => {
    const [idea] = buildModeBriefing("hibrido", "nota", [draft({})], bySymbol, 10).ideas;
    expect(idea!.risk.factors.map((f) => f.key)).toContain("conflicto");
    expect(idea!.technicalAlignment).toBe(85);
    expect(idea!.fundamentalAlignment).toBe(15);
    expect(idea!.lessons.length).toBeGreaterThan(0);
  });

  it("ordena las ideas de menos a más riesgosas", () => {
    const { ideas } = buildModeBriefing("tecnico", "nota", [draft({ leverage: 8 }), draft({ leverage: 1 })], bySymbol, 10);
    expect(ideas.map((i) => i.leverage)).toEqual([1, 8]);
  });
});
