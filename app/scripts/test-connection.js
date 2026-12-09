import { getAccessToken, graphql } from '../src/shopify.js';

try {
  const token = await getAccessToken();
  console.log(`✔ Access token hämtad (${token.slice(0, 8)}…)`);

  const data = await graphql(`#graphql
    {
      shop { name currencyCode }
      products(first: 5, sortKey: TITLE) { nodes { title tags } }
      productsCount { count }
    }
  `);

  console.log(`✔ Butik: ${data.shop.name} (${data.shop.currencyCode})`);
  console.log(`✔ Antal produkter: ${data.productsCount.count}`);
  for (const p of data.products.nodes) {
    console.log(`   - ${p.title} [${p.tags.join(', ')}]`);
  }
} catch (err) {
  console.error('✖', err.message);
  process.exit(1);
}
