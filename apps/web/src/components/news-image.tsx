import Image from "next/image";
import { cn } from "@/components/ui";

// Hosts de las portadas que Next puede achicar (ver images.remotePatterns en next.config.ts).
const OPTIMIZED_HOSTS = new Set(["cdn.sanity.io", "s3-images.ctmedia.io", "cdn.decrypt.co", "www.tbstat.com"]);

function hostOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.hostname : null;
  } catch {
    return null;
  }
}

/** Portada de una noticia. Si no hay foto, un fondo con el nombre del medio. */
export function NewsImage({
  src,
  source,
  sizes,
  className,
}: {
  src: string | null | undefined;
  source: string;
  sizes: string;
  className?: string;
}) {
  const host = src ? hostOf(src) : null;
  return (
    <div className={cn("relative overflow-hidden bg-raised", className)}>
      {src && host ? (
        <Image
          src={src}
          alt=""
          fill
          sizes={sizes}
          unoptimized={!OPTIMIZED_HOSTS.has(host)}
          className="object-cover transition-transform duration-700 group-hover:scale-105"
        />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-ink-3">{source}</span>
      )}
    </div>
  );
}
