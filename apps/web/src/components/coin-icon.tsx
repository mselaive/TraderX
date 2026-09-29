import Image from "next/image";
import { cn } from "@/components/ui";

/** Logo de la moneda (CoinGecko) o, si no hay, sus iniciales. Es decorativo: el ticker va al lado. */
export function CoinIcon({
  symbol,
  image,
  size = 20,
  className,
}: {
  symbol: string;
  image: string | null | undefined;
  size?: number;
  className?: string;
}) {
  if (image) {
    return (
      <Image
        src={image}
        alt=""
        width={size}
        height={size}
        unoptimized
        className={cn("shrink-0 rounded-full bg-raised", className)}
      />
    );
  }
  const base = symbol.replace(/USDT$/, "").replace(/^\d+/, "");
  return (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center rounded-full bg-raised font-semibold text-ink-2", className)}
      style={{ width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.4)) }}
    >
      {base.slice(0, size >= 28 ? 2 : 1)}
    </span>
  );
}
