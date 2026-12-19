import { createAdminClient } from "@/lib/supabase/admin";
import { generateEmbedding768 } from "@/lib/ai/geminiClient";
import type {
  CatalogItem,
  ConsignmentSlab,
  HybridCatalogMatch,
} from "@/types/database";

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function diceBigrams(str: string): Set<string> {
  const s = ` ${str} `;
  const grams = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) {
    grams.add(s.slice(i, i + 2));
  }
  return grams;
}

export function trigramLikeSimilarity(aRaw: string, bRaw: string): number {
  const a = normalizeText(aRaw);
  const b = normalizeText(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.88;

  const gramsA = diceBigrams(a);
  const gramsB = diceBigrams(b);
  let overlap = 0;
  for (const g of gramsA) {
    if (gramsB.has(g)) overlap++;
  }
  const dice = (2 * overlap) / (gramsA.size + gramsB.size);

  const tokensA = new Set(a.split(" "));
  const tokensB = new Set(b.split(" "));
  let tokenOverlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) tokenOverlap++;
  }
  const jaccard =
    tokenOverlap / Math.max(1, tokensA.size + tokensB.size - tokenOverlap);

  return Math.max(dice, jaccard);
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? Math.max(0, dot / denom) : 0;
}

export async function hybridCatalogSearch(params: {
  organizationId: string;
  queryText: string;
  matchCount?: number;
}): Promise<{
  matches: HybridCatalogMatch[];
  usedRpc: boolean;
}> {
  const admin = createAdminClient();
  const limit = params.matchCount ?? 5;
  const queryText = params.queryText.trim();

  if (!queryText) {
    return { matches: [], usedRpc: false };
  }

  const queryEmbedding = await generateEmbedding768(queryText);

  // 1. Prefer PostgreSQL hybrid_catalog_search RPC (from migration 002)
  const { data: rpcRows, error: rpcErr } = await admin.rpc(
    "hybrid_catalog_search",
    {
      p_org_id: params.organizationId,
      p_query_text: queryText,
      p_query_embedding: queryEmbedding,
      p_match_count: limit,
    }
  );

  if (!rpcErr && Array.isArray(rpcRows)) {
    const matches: HybridCatalogMatch[] = rpcRows.map((row) => ({
      id: String(row.id),
      sku_code: String(row.sku_code),
      name: String(row.name),
      synonyms: Array.isArray(row.synonyms) ? row.synonyms.map(String) : [],
      unit: String(row.unit),
      base_price_inr: Number(row.base_price_inr),
      consignment_slabs: Array.isArray(row.consignment_slabs)
        ? (row.consignment_slabs as ConsignmentSlab[])
        : [],
      trigram_score: Number(row.trigram_score ?? 0),
      vector_score: Number(row.vector_score ?? 0),
      combined_score: Number(row.combined_score ?? 0),
    }));
    return { matches, usedRpc: true };
  }

  // 2. Deterministic TypeScript fallback when 002 migration RPC isn't applied yet
  const { data: liveItems } = await admin
    .from("catalog_items")
    .select("*")
    .eq("organization_id", params.organizationId)
    .eq("status", "live");

  const scored: HybridCatalogMatch[] = ((liveItems ?? []) as CatalogItem[]).map(
    (item) => {
      const skuExact =
        normalizeText(item.sku_code) === normalizeText(queryText) ? 1.0 : 0.0;
      const skuScore = trigramLikeSimilarity(item.sku_code, queryText);
      const nameScore = trigramLikeSimilarity(item.name, queryText);
      const synScores = (item.synonyms ?? []).map((syn) =>
        trigramLikeSimilarity(syn, queryText)
      );
      const bestSyn = synScores.length > 0 ? Math.max(...synScores) : 0;
      const trigramScore = Math.max(skuExact, skuScore, nameScore, bestSyn);

      let vectorScore = 0;
      if (queryEmbedding && Array.isArray(item.embedding)) {
        vectorScore = cosineSimilarity(queryEmbedding, item.embedding);
      }

      const combinedScore =
        vectorScore > 0
          ? Math.max(trigramScore, 0.45 * trigramScore + 0.55 * vectorScore)
          : trigramScore;

      return {
        id: item.id,
        sku_code: item.sku_code,
        name: item.name,
        synonyms: item.synonyms ?? [],
        unit: item.unit,
        base_price_inr: Number(item.base_price_inr),
        consignment_slabs: item.consignment_slabs ?? [],
        hsn_code: item.hsn_code ?? null,
        gst_rate_pct: item.gst_rate_pct ?? 18,
        trigram_score: Math.round(trigramScore * 1000) / 1000,
        vector_score: Math.round(vectorScore * 1000) / 1000,
        combined_score: Math.round(combinedScore * 1000) / 1000,
      };
    }
  );

  scored.sort((a, b) => b.combined_score - a.combined_score);
  return {
    matches: scored.slice(0, limit),
    usedRpc: false,
  };
}
