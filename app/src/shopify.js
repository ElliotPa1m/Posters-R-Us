const API_VERSION = '2026-10';

const { SHOPIFY_SHOP, SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET } = process.env;

if (!SHOPIFY_SHOP || !SHOPIFY_CLIENT_ID || !SHOPIFY_CLIENT_SECRET) {
  throw new Error('Saknar SHOPIFY_SHOP, SHOPIFY_CLIENT_ID eller SHOPIFY_CLIENT_SECRET i .env');
}

const SHOP_URL = `https://${SHOPIFY_SHOP}.myshopify.com`;

let cachedToken = null;
let tokenExpiresAt = 0;

export async function getAccessToken() {

  if (cachedToken && Date.now() < tokenExpiresAt - 60_000) return cachedToken;

  const res = await fetch(`${SHOP_URL}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: SHOPIFY_CLIENT_ID,
      client_secret: SHOPIFY_CLIENT_SECRET,
    }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new Error(
      `Kunde inte hämta access token (${res.status}): ${body.error ?? ''} ${body.error_description ?? ''}`.trim()
    );
  }

  cachedToken = body.access_token;
  tokenExpiresAt = Date.now() + body.expires_in * 1000;
  return cachedToken;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function graphql(query, variables = {}, attempt = 1) {
  const token = await getAccessToken();

  const res = await fetch(`${SHOP_URL}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': token,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (res.status === 429 && attempt <= 5) {
    await sleep(1000 * attempt);
    return graphql(query, variables, attempt + 1);
  }
  if (!res.ok) {
    throw new Error(`Shopify svarade ${res.status}: ${await res.text()}`);
  }

  const body = await res.json();
  if (body.errors?.length) {
    const throttled = body.errors.some((e) => e.extensions?.code === 'THROTTLED');
    if (throttled && attempt <= 5) {
      await sleep(1000 * attempt);
      return graphql(query, variables, attempt + 1);
    }
    throw new Error(`GraphQL-fel: ${body.errors.map((e) => e.message).join('; ')}`);
  }
  return body.data;
}

const PRODUCTS_QUERY = `#graphql
  query Products($cursor: String) {
    products(first: 50, after: $cursor, sortKey: TITLE) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        title
        handle
        tags
        status
        totalInventory
        featuredMedia { preview { image { url } } }
        variants(first: 20) {
          nodes {
            id
            title
            sku
            price
            inventoryQuantity
            inventoryItem { id tracked }
            selectedOptions { name value }
          }
        }
      }
    }
  }
`;

export async function fetchAllProducts() {
  const products = [];
  let cursor = null;

  do {
    const data = await graphql(PRODUCTS_QUERY, { cursor });
    const page = data.products;
    for (const p of page.nodes) {
      products.push({
        id: p.id,
        title: p.title,
        handle: p.handle,
        tags: p.tags,
        status: p.status,
        totalInventory: p.totalInventory,
        image: p.featuredMedia?.preview?.image?.url ?? null,
        series: p.tags.filter((t) => t.startsWith('serie:')).map((t) => t.slice(6)),
        isBundle: p.tags.includes('paket'),
        variants: p.variants.nodes.map((v) => ({
          id: v.id,
          title: v.title,
          sku: v.sku,
          price: Number(v.price),
          inventoryQuantity: v.inventoryQuantity,
          inventoryItemId: v.inventoryItem.id,
          tracked: v.inventoryItem.tracked,
          options: Object.fromEntries(v.selectedOptions.map((o) => [o.name, o.value])),
        })),
      });
    }
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (cursor);

  return products;
}

export async function fetchInventoryLevels(inventoryItemIds) {
  const result = new Map();
  for (let i = 0; i < inventoryItemIds.length; i += 50) {
    const ids = inventoryItemIds.slice(i, i + 50);
    const data = await graphql(
      `#graphql
      query Levels($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on InventoryItem {
            id
            inventoryLevels(first: 10) {
              nodes {
                location { id name }
                quantities(names: ["available"]) { name quantity }
              }
            }
          }
        }
      }`,
      { ids }
    );
    for (const item of data.nodes) {
      if (!item) continue;
      result.set(
        item.id,
        item.inventoryLevels.nodes.map((l) => ({
          locationId: l.location.id,
          locationName: l.location.name,
          available: l.quantities.find((q) => q.name === 'available')?.quantity ?? 0,
        }))
      );
    }
  }
  return result;
}

function assertNoUserErrors(result, label) {
  const errors = result?.userErrors ?? [];
  if (errors.length) {
    throw new Error(`${label}: ${errors.map((e) => e.message).join('; ')}`);
  }
}

export async function updateVariants(productId, variants) {
  const data = await graphql(
    `#graphql
    mutation UpdateVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        productVariants { id price }
        userErrors { field message }
      }
    }`,
    { productId, variants }
  );
  assertNoUserErrors(data.productVariantsBulkUpdate, 'productVariantsBulkUpdate');
  return data.productVariantsBulkUpdate.productVariants;
}

export async function setInventory(quantities, referenceUri) {
  const data = await graphql(
    `#graphql
    mutation SetInventory($input: InventorySetQuantitiesInput!, $idempotencyKey: String!) {
      inventorySetQuantities(input: $input) @idempotent(key: $idempotencyKey) {
        inventoryAdjustmentGroup { changes { name delta quantityAfterChange } }
        userErrors { code field message }
      }
    }`,
    {
      input: {
        name: 'available',
        reason: 'correction',
        referenceDocumentUri: referenceUri,
        quantities,
      },
      idempotencyKey: crypto.randomUUID(),
    }
  );
  const errors = data.inventorySetQuantities.userErrors;
  if (errors.length) {
    const unique = [...new Set(errors.map((e) => e.message))];
    throw new Error(`inventorySetQuantities: ${unique.join('; ')}`);
  }
  return data.inventorySetQuantities.inventoryAdjustmentGroup;
}

export async function createProduct(product, imageUrl) {
  const media = imageUrl
    ? [{ originalSource: imageUrl, mediaContentType: 'IMAGE', alt: product.title }]
    : [];
  const data = await graphql(
    `#graphql
    mutation CreateProduct($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
      productCreate(product: $product, media: $media) {
        product { id handle variants(first: 1) { nodes { id } } }
        userErrors { field message }
      }
    }`,
    { product, media }
  );
  assertNoUserErrors(data.productCreate, 'productCreate');
  const p = data.productCreate.product;
  return { id: p.id, handle: p.handle, variantId: p.variants.nodes[0].id };
}

export async function publishToOnlineStore(productId) {
  const pubs = await graphql(`#graphql
    { publications(first: 20) { nodes { id name } } }
  `);
  const online = pubs.publications.nodes.find((p) => /online store|webbshop/i.test(p.name));
  if (!online) throw new Error('Hittade ingen Online Store-publicering');

  const data = await graphql(
    `#graphql
    mutation Publish($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }`,
    { id: productId, input: [{ publicationId: online.id }] }
  );
  assertNoUserErrors(data.publishablePublish, 'publishablePublish');
}