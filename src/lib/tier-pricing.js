/** Quantity-tier unit prices. Last tier is the open-ended break. */

/**
 * Shared cart and disposable breaks. Not tied to a product listing.
 * 1–10 $20, 11–50 $19, 51–99 $18, 100+ $16.
 * High 90s 2g Vape and Sherb x Doja Live Resin Vape are not in this list.
 */
export const HOLLOW_TIPS_TIERS = [
  { max: 10, price: 20 },
  { max: 50, price: 19 },
  { max: 99, price: 18 },
  { max: null, price: 16 },
];

export const HOLLOW_TIPS_BATCHES = [
  'B420-2026-HOLLOW-TIP-20',
  'B420-2026-ENVY-SPLITZ',
  'B420-2026-CRYBABY-TRIOS',
  'B420-2026-WM-P6V2',
  'B420-2026-MUHA-AIO',
  'B420-2026-1402',
  'B420-2026-1404',
  'B420-2026-1405',
  'B420-2026-1406',
  'B420-2026-1408',
  'B420-2026-2001',
  'B420-2026-2002',
  'B420-2026-2003',
  'B420-2026-2004',
  'B420-2026-2006',
  'B420-2026-2007',
  'B420-2026-2008',
  'B420-2026-2010',
];

export const TIER_CATALOG = {
  'B420-2026-DEVOUR-1500': {
    tiers: [
      { max: 9, price: 20 },
      { max: 49, price: 18 },
      { max: 99, price: 16.5 },
      { max: null, price: 15 },
    ],
  },
  'B420-2026-DEVOUR-STRIPS': {
    tiers: [
      { max: 9, price: 20 },
      { max: 49, price: 18 },
      { max: 99, price: 16.5 },
      { max: null, price: 15 },
    ],
  },
  'B420-2026-DEVOUR-NANO500': {
    tiers: [
      { max: 9, price: 25 },
      { max: 49, price: 20 },
      { max: 99, price: 17.5 },
      { max: null, price: 16 },
    ],
  },
  'B420-2026-JUUG-2G': {
    tiers: [
      { max: 9, price: 20 },
      { max: 49, price: 18 },
      { max: 99, price: 17 },
      { max: null, price: 15 },
    ],
  },
  'B420-2026-HEADY-1G': {
    tiers: [
      { max: 9, price: 15 },
      { max: 49, price: 13.5 },
      { max: 99, price: 12 },
      { max: null, price: 10 },
    ],
  },
  'B420-2026-1409': {
    tiers: [
      { max: 9, price: 20 },
      { max: 49, price: 18 },
      { max: 99, price: 16.5 },
      { max: null, price: 15 },
    ],
  },
  'B420-2026-1602': {
    tiers: [
      { max: 9, price: 20 },
      { max: 49, price: 18 },
      { max: 99, price: 16.5 },
      { max: null, price: 15 },
    ],
  },
};

for (const batch of HOLLOW_TIPS_BATCHES) {
  TIER_CATALOG[batch] = { tiers: HOLLOW_TIPS_TIERS };
}

/**
 * Growing Pains jars. Each flavor is its own batch, so flavors are not pooled.
 * 1 jar $140. 2 or more of that same flavor are $137.50 each ($275 / $412.50 / $550).
 */
export const GP_JAR_TIERS = [
  { max: 1, price: 140 },
  { max: null, price: 137.5 },
];

export const GP_JAR_BATCHES = [
  'B420-2026-GP01',
  'B420-2026-GP02',
  'B420-2026-GP03',
  'B420-2026-GP04',
  'B420-2026-GP05',
  'B420-2026-GP06',
  'B420-2026-GP07',
  'B420-2026-GP08',
];

for (const batch of GP_JAR_BATCHES) {
  TIER_CATALOG[batch] = { tiers: GP_JAR_TIERS };
}

export function baseBatchOf(batch) {
  const id = String(batch || '');
  for (const key of Object.keys(TIER_CATALOG)) {
    if (id === key || id.startsWith(`${key}-`)) return key;
  }
  return null;
}

export function unitPriceForQty(base, qty) {
  const cfg = TIER_CATALOG[base];
  if (!cfg) return null;
  const n = Math.max(1, Math.round(Number(qty) || 1));
  for (const tier of cfg.tiers) {
    if (tier.max == null || n <= tier.max) return tier.price;
  }
  return cfg.tiers[cfg.tiers.length - 1].price;
}

/** Mixed flavors of the same product share one quantity break. Mutates lines. */
export function applyTierPrices(items) {
  const groups = new Map();
  for (const item of items || []) {
    const base = baseBatchOf(item?.baseBatch || item?.batch);
    if (!base) continue;
    if (!groups.has(base)) groups.set(base, []);
    groups.get(base).push(item);
  }
  let changed = false;
  for (const [base, list] of groups) {
    const qty = list.reduce((n, it) => {
      const q = Math.round(Number(it.qty) || 1);
      return n + (Number.isFinite(q) && q > 0 ? q : 1);
    }, 0);
    const price = unitPriceForQty(base, qty);
    if (price == null) continue;
    for (const it of list) {
      if (Number(it.price) !== price) {
        it.price = price;
        changed = true;
      }
      if (!it.baseBatch) it.baseBatch = base;
    }
  }
  return changed;
}
