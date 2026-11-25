import { MODEL_CONFIG, type ModelConfig } from "@/config/model";
import { prisma } from "@/lib/db";

type Json = unknown;

/** Deep-merge plain objects; arrays and scalars from `override` replace the default. */
export function mergeConfig<T>(base: T, override: Json): T {
  if (!override || typeof override !== "object" || Array.isArray(override)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(override as Record<string, unknown>)) {
    if (!(k in out)) continue; // ignore unknown keys
    const b = out[k];
    out[k] = b && typeof b === "object" && !Array.isArray(b) ? mergeConfig(b, v) : v;
  }
  return out as T;
}

/** Defaults from src/config/model.ts with /admin overrides applied. */
export async function getModelConfig(): Promise<ModelConfig> {
  const row = await prisma.modelConfigOverride.findUnique({ where: { id: 1 } });
  return mergeConfig(MODEL_CONFIG, row?.json);
}
