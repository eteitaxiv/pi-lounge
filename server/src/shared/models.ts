/**
 * Model-picker helpers shared by the server and the web client.
 *
 * pi's RPC exposes the full configured catalogue (`get_available_models`) but
 * not the session's scoped subset. The Lounge bridge writes that subset to a
 * per-chat file; these helpers keep grouping/selection deterministic on both
 * sides of the wire.
 */

export interface ModelLike {
  id: string;
  name?: string;
  provider: string;
  [key: string]: unknown;
}

export interface ModelGroup {
  provider: string;
  models: ModelLike[];
}

export function modelKey(model: Pick<ModelLike, "provider" | "id">): string {
  return `${model.provider}/${model.id}`;
}

export function isSameModel(
  a: Pick<ModelLike, "provider" | "id"> | null | undefined,
  b: Pick<ModelLike, "provider" | "id"> | null | undefined,
): boolean {
  return !!a && !!b && a.provider === b.provider && a.id === b.id;
}

/**
 * Group models under provider headings, preserving the incoming model order
 * inside each provider (pi's scoped order is meaningful). Providers are
 * alphabetical so the same model id from two providers can never be confused.
 */
export function groupModelsByProvider(models: ModelLike[]): ModelGroup[] {
  const groups = new Map<string, ModelLike[]>();
  for (const model of models) {
    if (!model || typeof model.id !== "string" || typeof model.provider !== "string") continue;
    const list = groups.get(model.provider);
    if (list) list.push(model);
    else groups.set(model.provider, [model]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([provider, items]) => ({ provider, models: items }));
}

/** Parse the bridge's scoped-models file; malformed/missing data means "all". */
export function parseScopedModels(raw: unknown): ModelLike[] {
  const models = (raw as { models?: unknown } | null)?.models;
  if (!Array.isArray(models)) return [];
  return models.filter(
    (m): m is ModelLike =>
      !!m && typeof m === "object" && typeof (m as ModelLike).id === "string" && typeof (m as ModelLike).provider === "string",
  );
}