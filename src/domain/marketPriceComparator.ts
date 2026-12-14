import type {
  CompetitorPriceEntry,
  MarketCompetitor,
  MarketPriceSourceType,
  Product,
} from './types';
import { calculateMarginStats, roundMoney } from './validation';

/**
 * Contract prepared for future official external price APIs or merchant-owned JSON feeds.
 * No client-side scraping or simulated remote fetching is executed.
 */
export interface ExternalPriceSourceAdapter {
  readonly id: string;
  readonly label: string;
  readonly providerType: 'manual' | 'official_api' | 'custom_feed';
  readonly supportsAutomaticSync: boolean;
  fetchProductPrices?(productQuery: string): Promise<Array<{
    competitorName: string;
    price: number;
    observedDate: string;
    sourceUrl?: string;
  }>>;
}

export const MANUAL_VERIFIED_PRICE_ADAPTER: ExternalPriceSourceAdapter = {
  id: 'manual_verified_entries',
  label: 'Carga manual / presupuesto / enlace HTTPS verificado',
  providerType: 'manual',
  supportsAutomaticSync: false,
};

export interface ValidatedMarketCompetitorInput {
  name: string;
  zoneOrChannel?: string;
  websiteUrl?: string;
  notes?: string;
  active: boolean;
}

export function validateMarketCompetitorInput(raw: {
  name: string;
  zoneOrChannel?: string;
  websiteUrl?: string;
  notes?: string;
  active?: boolean;
}): { ok: true; value: ValidatedMarketCompetitorInput } | { ok: false; error: string } {
  const name = raw.name.trim();
  if (!name || name.length > 120) {
    return { ok: false, error: 'El nombre del competidor debe tener entre 1 y 120 caracteres.' };
  }
  const zoneOrChannel = raw.zoneOrChannel?.trim();
  if (zoneOrChannel && zoneOrChannel.length > 120) {
    return { ok: false, error: 'La zona o canal no puede superar 120 caracteres.' };
  }
  const websiteUrl = raw.websiteUrl?.trim();
  if (websiteUrl) {
    if (websiteUrl.length > 300 || !/^https:\/\/.+/i.test(websiteUrl)) {
      return {
        ok: false,
        error: 'El sitio web del competidor debe comenzar con https:// y tener hasta 300 caracteres.',
      };
    }
  }
  const notes = raw.notes?.trim();
  if (notes && notes.length > 400) {
    return { ok: false, error: 'Las notas no pueden superar 400 caracteres.' };
  }
  return {
    ok: true,
    value: {
      name,
      zoneOrChannel: zoneOrChannel || undefined,
      websiteUrl: websiteUrl || undefined,
      notes: notes || undefined,
      active: raw.active !== false,
    },
  };
}

export interface ValidatedCompetitorPriceInput {
  competitorId: string;
  competitorName: string;
  productId: string;
  productName: string;
  competitorPrice: number;
  ownPriceSnapshot: number;
  observedDate: string;
  sourceType: MarketPriceSourceType;
  sourceUrl?: string;
  sourceLabel?: string;
  notes?: string;
}

export function validateCompetitorPriceInput(raw: {
  competitorId: string;
  competitorName: string;
  productId: string;
  productName: string;
  competitorPrice: string | number;
  ownPriceSnapshot: string | number;
  observedDate: string;
  sourceType: MarketPriceSourceType;
  sourceUrl?: string;
  sourceLabel?: string;
  notes?: string;
}): { ok: true; value: ValidatedCompetitorPriceInput } | { ok: false; error: string } {
  const competitorId = raw.competitorId.trim();
  const competitorName = raw.competitorName.trim();
  const productId = raw.productId.trim();
  const productName = raw.productName.trim();
  if (!competitorId || !competitorName || competitorName.length > 120) {
    return { ok: false, error: 'Seleccioná un competidor válido.' };
  }
  if (!productId || !productName || productName.length > 120) {
    return { ok: false, error: 'Seleccioná un producto del catálogo.' };
  }

  const competitorPrice = Number(raw.competitorPrice);
  if (!Number.isFinite(competitorPrice) || competitorPrice <= 0 || competitorPrice > 1000000000) {
    return { ok: false, error: 'El precio del competidor debe ser mayor a 0.' };
  }
  const ownPriceSnapshot = Number(raw.ownPriceSnapshot);
  if (!Number.isFinite(ownPriceSnapshot) || ownPriceSnapshot < 0 || ownPriceSnapshot > 1000000000) {
    return { ok: false, error: 'El precio propio de referencia no puede ser negativo.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.observedDate)) {
    return { ok: false, error: 'La fecha de relevamiento debe tener formato AAAA-MM-DD.' };
  }

  const sourceUrl = raw.sourceUrl?.trim();
  if (raw.sourceType === 'verified_url' && !sourceUrl) {
    return { ok: false, error: 'Indicá el enlace HTTPS verificado cuando elegís fuente web.' };
  }
  if (sourceUrl && (sourceUrl.length > 300 || !/^https:\/\/.+/i.test(sourceUrl))) {
    return { ok: false, error: 'La URL de referencia debe comenzar con https:// (máx. 300 caracteres).' };
  }
  const sourceLabel = raw.sourceLabel?.trim();
  if (sourceLabel && sourceLabel.length > 120) {
    return { ok: false, error: 'La etiqueta de origen no puede superar 120 caracteres.' };
  }
  const notes = raw.notes?.trim();
  if (notes && notes.length > 400) {
    return { ok: false, error: 'Las notas no pueden superar 400 caracteres.' };
  }

  return {
    ok: true,
    value: {
      competitorId,
      competitorName,
      productId,
      productName,
      competitorPrice: roundMoney(competitorPrice),
      ownPriceSnapshot: roundMoney(ownPriceSnapshot),
      observedDate: raw.observedDate,
      sourceType: raw.sourceType,
      sourceUrl: sourceUrl || undefined,
      sourceLabel: sourceLabel || undefined,
      notes: notes || undefined,
    },
  };
}

export type MarketPositionStatus = 'below_market' | 'competitive' | 'above_market';

export interface ProductMarketComparisonRow {
  productId: string;
  productName: string;
  ownSalePrice: number;
  ownCostPrice: number;
  ownMarginPct: number | null;
  competitorsCount: number;
  latestEntries: CompetitorPriceEntry[];
  marketMinPrice: number;
  marketAvgPrice: number;
  marketMaxPrice: number;
  gapVsMarketAvgPct: number; // +10 means own price is 10% above competitor avg
  position: MarketPositionStatus;
  // Margin simulation if matching competitor prices
  projectedMarginAtMarketMinPct: number | null;
  projectedMarginAtMarketAvgPct: number | null;
  matchingMinBreaksMargin: boolean;
  evolutionHistory: CompetitorPriceEntry[];
}

export interface MarketComparisonSummary {
  totalCompetitorsActive: number;
  totalObservationsCount: number;
  comparedProductsCount: number;
  aboveMarketCount: number;
  competitiveCount: number;
  belowMarketCount: number;
  rows: ProductMarketComparisonRow[];
}

export function computeMarketPriceComparison(params: {
  products: Product[];
  competitors: MarketCompetitor[];
  priceEntries: CompetitorPriceEntry[];
}): MarketComparisonSummary {
  const productById = new Map(params.products.map((p) => [p.id, p]));
  const entriesByProduct = new Map<string, CompetitorPriceEntry[]>();

  for (const entry of params.priceEntries) {
    const arr = entriesByProduct.get(entry.productId) ?? [];
    arr.push(entry);
    entriesByProduct.set(entry.productId, arr);
  }

  const rows: ProductMarketComparisonRow[] = [];

  for (const [productId, entries] of entriesByProduct.entries()) {
    const product = productById.get(productId);
    const ownSalePrice = product ? product.salePrice : entries[0]?.ownPriceSnapshot ?? 0;
    const ownCostPrice = product ? product.costPrice : 0;
    const productName = product ? product.name : entries[0]?.productName ?? 'Producto';

    const sortedHistory = [...entries].sort((a, b) =>
      b.observedDate.localeCompare(a.observedDate) ||
      (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)
    );

    // Keep latest entry per competitorId for current market snapshot
    const latestByComp = new Map<string, CompetitorPriceEntry>();
    for (const entry of sortedHistory) {
      if (!latestByComp.has(entry.competitorId)) {
        latestByComp.set(entry.competitorId, entry);
      }
    }
    const latestEntries = Array.from(latestByComp.values());
    if (latestEntries.length === 0) continue;

    const prices = latestEntries.map((e) => e.competitorPrice);
    const marketMinPrice = Math.min(...prices);
    const marketMaxPrice = Math.max(...prices);
    const marketAvgPrice = roundMoney(prices.reduce((acc, p) => acc + p, 0) / prices.length);

    const gapVsMarketAvgPct =
      marketAvgPrice > 0
        ? Math.round(((ownSalePrice - marketAvgPrice) / marketAvgPrice) * 1000) / 10
        : 0;

    let position: MarketPositionStatus = 'competitive';
    if (gapVsMarketAvgPct > 5) {
      position = 'above_market';
    } else if (gapVsMarketAvgPct < -5) {
      position = 'below_market';
    }

    const ownStats = calculateMarginStats(ownCostPrice, ownSalePrice);
    const minMatchStats = calculateMarginStats(ownCostPrice, marketMinPrice);
    const avgMatchStats = calculateMarginStats(ownCostPrice, marketAvgPrice);

    const matchingMinBreaksMargin =
      ownCostPrice > 0 &&
      (marketMinPrice <= ownCostPrice ||
        (minMatchStats.grossMarginPct !== null && minMatchStats.grossMarginPct < 15));

    rows.push({
      productId,
      productName,
      ownSalePrice,
      ownCostPrice,
      ownMarginPct: ownStats.grossMarginPct,
      competitorsCount: latestEntries.length,
      latestEntries,
      marketMinPrice,
      marketAvgPrice,
      marketMaxPrice,
      gapVsMarketAvgPct,
      position,
      projectedMarginAtMarketMinPct: ownCostPrice > 0 ? minMatchStats.grossMarginPct : null,
      projectedMarginAtMarketAvgPct: ownCostPrice > 0 ? avgMatchStats.grossMarginPct : null,
      matchingMinBreaksMargin,
      evolutionHistory: [...sortedHistory].reverse(), // chronological for timeline
    });
  }

  rows.sort((a, b) => Math.abs(b.gapVsMarketAvgPct) - Math.abs(a.gapVsMarketAvgPct));

  return {
    totalCompetitorsActive: params.competitors.filter((c) => c.active).length,
    totalObservationsCount: params.priceEntries.length,
    comparedProductsCount: rows.length,
    aboveMarketCount: rows.filter((r) => r.position === 'above_market').length,
    competitiveCount: rows.filter((r) => r.position === 'competitive').length,
    belowMarketCount: rows.filter((r) => r.position === 'below_market').length,
    rows,
  };
}
