import type { PreferencesValues } from "@/components/preferences-form";
import type { TraderProfile } from "@/lib/data";
import type { Experience } from "@/lib/labels";

export function toPreferencesValues(displayName: string, prefs: TraderProfile): PreferencesValues {
  return {
    displayName,
    experience: prefs.experience as Experience,
    mode: prefs.mode,
    technicalWeight: Math.round(Number(prefs.technical_weight) * 100),
    maxRisk: prefs.max_risk,
    maxLeverage: prefs.max_leverage,
    horizon: prefs.horizon,
    briefingHour: prefs.briefing_hour,
    timezone: prefs.timezone,
    excludedSymbols: prefs.excluded_symbols,
  };
}
