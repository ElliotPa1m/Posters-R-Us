import {fetchAllProducts,fetchInventoryLevels,updateVariants,setInventory,createProduct,publishToOnlineStore} from './shopify.js';
import { insertLog, updateLog } from './db.js';

export const ACTIONS = {
  price: 'Ändra pris',
  inventory: 'Ändra lager',
  bundle: 'Skapa paket',
};

function matchesVariantFilters(variant, filters = {}) {
  const { sizes = [], frames = [] } = filters;
  if (sizes.length && !sizes.includes(variant.options.Storlek)) return false;
  if (frames.length && !frames.includes(variant.options.Ram)) return false;
  return true;
}

function roundPrice(value, endWith9) {
  let rounded = Math.round(value);
  if (endWith9) rounded = Math.ceil((rounded + 1) / 10) * 10 - 1;
  return Math.max(1, rounded);
}

function selectedVariants(products, productIds, filters) {
  const ids = new Set(productIds ?? []);
  const rows = [];
  for (const p of products) {
    if (!ids.has(p.id)) continue;
    for (const v of p.variants) {
      if (matchesVariantFilters(v, filters)) rows.push({ product: p, variant: v });
    }
  }
  return rows;
}

function toNumber(value, name) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`Ogiltigt värde för ${name}`);
  return n;
}

function planPrice(products, { productIds, filters, params }) {
  const { mode } = params;
  const value = toNumber(params.value, 'pris');
  const endWith9 = Boolean(params.endWith9);
  if (!['percent', 'amount', 'set'].includes(mode)) throw new Error('Okänt prisläge');

  return selectedVariants(products, productIds, filters)
    .map(({ product, variant }) => {
      const old = variant.price;
      const raw =
        mode === 'percent' ? old * (1 + value / 100) : mode === 'amount' ? old + value : value;
      const next = roundPrice(raw, endWith9);
      return {
        productId: product.id,
        productTitle: product.title,
        variantId: variant.id,
        variantTitle: variant.title,
        field: 'price',
        oldValue: old,
        newValue: next,
      };
    })
    .filter((c) => c.oldValue !== c.newValue);
}

async function planInventory(products, { productIds, filters, params }) {
  const { mode } = params;
  const value = Math.trunc(toNumber(params.value, 'lager'));
  if (!['set', 'adjust'].includes(mode)) throw new Error('Okänt lagerläge');

  const rows = selectedVariants(products, productIds, filters).filter(({ variant }) => variant.tracked);
  const levels = await fetchInventoryLevels(rows.map(({ variant }) => variant.inventoryItemId));

  return rows
    .map(({ product, variant }) => {
      
      const itemLevels = levels.get(variant.inventoryItemId) ?? [];
      const level = [...itemLevels].sort((a, b) => b.available - a.available)[0];
      if (!level) return null;

      const old = level.available;
      const next = Math.max(0, mode === 'set' ? value : old + value);
      return {
        productId: product.id,
        productTitle: product.title,
        variantId: variant.id,
        variantTitle: variant.title,
        inventoryItemId: variant.inventoryItemId,
        locationId: level.locationId,
        locationName: level.locationName,
        field: 'inventory',
        oldValue: old,
        newValue: next,
      };
    })
    .filter((c) => c && c.oldValue !== c.newValue);
}

function planBundle(products, { params }) {
  const { series, size = 'A3' } = params;
  const discount = toNumber(params.discountPercent ?? 15, 'rabatt');
  if (discount < 0 || discount >= 100) throw new Error('Rabatten måste vara 0–99 %');

  const films = products.filter((p) => !p.isBundle && p.series.includes(series));
  if (films.length < 2) throw new Error(`Serien "${series}" har färre än två filmer`);

  const components = films.map((p) => {
    const v = p.variants.find((x) => x.options.Storlek === size && x.options.Ram === 'Ingen ram');
    if (!v) throw new Error(`${p.title} saknar varianten ${size} / Ingen ram`);
    return { productId: p.id, title: p.title, price: v.price, image: p.image };
  });

  const fullPrice = components.reduce((sum, c) => sum + c.price, 0);
  const bundlePrice = roundPrice(fullPrice * (1 - discount / 100), true);
  const seriesName = series
    .split('-')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
  const title = `${seriesName} – Paket (${components.length} affischer, ${size})`;

  const existing = products.find((p) => p.isBundle && p.title === title);

  return [
    {
      field: 'bundle',
      productTitle: title,
      series,
      size,
      discountPercent: discount,
      components: components.map((c) => c.title),
      oldValue: fullPrice,
      newValue: bundlePrice,
      image: components[0].image,
      existingProductId: existing?.id ?? null,
      warning: existing ? 'Ett paket med samma namn finns redan – det skapas inte igen' : null,
    },
  ];
}

const PLANNERS = { price: planPrice, inventory: planInventory, bundle: planBundle };

export async function planBatch(request) {
  const planner = PLANNERS[request.action];
  if (!planner) throw new Error(`Okänd åtgärd: ${request.action}`);
  const products = await fetchAllProducts();
  const changes = await planner(products, request);
  return { action: request.action, label: ACTIONS[request.action], changes };
}

async function executePrice(changes) {
  const byProduct = Map.groupBy(changes, (c) => c.productId);
  for (const [productId, items] of byProduct) {
    try {
      await updateVariants(
        productId,
        items.map((c) => ({ id: c.variantId, price: c.newValue.toFixed(2) }))
      );
      items.forEach((c) => (c.ok = true));
    } catch (err) {
      items.forEach((c) => ((c.ok = false), (c.error = err.message)));
    }
  }
}

async function executeInventory(changes, logId) {
  
  for (let i = 0; i < changes.length; i += 50) {
    const chunk = changes.slice(i, i + 50);
    try {
      await setInventory(
        chunk.map((c) => ({
          inventoryItemId: c.inventoryItemId,
          locationId: c.locationId,
          quantity: c.newValue,
          changeFromQuantity: c.oldValue,
        })),
        `posters-batch://logs/${logId}`
      );
      chunk.forEach((c) => (c.ok = true));
    } catch (err) {
      chunk.forEach((c) => ((c.ok = false), (c.error = err.message)));
    }
  }
}

async function executeBundle(changes) {
  for (const c of changes) {
    if (c.existingProductId) {
      c.ok = false;
      c.error = c.warning;
      continue;
    }
    try {
      const product = await createProduct(
        {
          title: c.productTitle,
          descriptionHtml:
            `<p>Samla hela serien! Paketet innehåller ${c.components.length} affischer i ${c.size} ` +
            `(utan ram) – ${c.discountPercent} % billigare än att köpa dem styckvis.</p>` +
            `<ul>${c.components.map((t) => `<li>${t}</li>`).join('')}</ul>`,
          vendor: 'Posters R Us',
          productType: 'Paket',
          tags: ['paket', `serie:${c.series}`, 'film'],
          status: 'ACTIVE',
        },
        c.image
      );
      await updateVariants(product.id, [
        { id: product.variantId, price: c.newValue.toFixed(2), inventoryItem: { tracked: false } },
      ]);
      c.createdProductId = product.id;
      c.createdHandle = product.handle;
      try {
        await publishToOnlineStore(product.id);
        c.published = true;
      } catch (err) {
        c.published = false;
        c.warning = `Skapad men inte publicerad i Webbshop: ${err.message}`;
      }
      c.ok = true;
    } catch (err) {
      c.ok = false;
      c.error = err.message;
    }
  }
}

const EXECUTORS = { price: executePrice, inventory: executeInventory, bundle: executeBundle };

export async function runBatch(request) {
  const started = Date.now();
  const plan = await planBatch(request);

  const logId = await insertLog({
    action: plan.action,
    label: plan.label,
    params: request.params ?? {},
    filters: request.filters ?? {},
    productCount: new Set(plan.changes.map((c) => c.productId ?? c.productTitle)).size,
    changeCount: plan.changes.length,
    status: 'running',
    changes: plan.changes,
  });

  try {
    if (plan.changes.length) await EXECUTORS[plan.action](plan.changes, logId);

    const failed = plan.changes.filter((c) => !c.ok).length;
    const status =
      plan.changes.length === 0 ? 'noop' : failed === 0 ? 'success' : failed === plan.changes.length ? 'failed' : 'partial';

    await updateLog(logId, {
      status,
      changes: plan.changes,
      okCount: plan.changes.length - failed,
      failedCount: failed,
      durationMs: Date.now() - started,
    });
    return { logId, status, okCount: plan.changes.length - failed, failedCount: failed };
  } catch (err) {
    await updateLog(logId, { status: 'failed', error: err.message, durationMs: Date.now() - started });
    throw err;
  }
}