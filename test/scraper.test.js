import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml, splitTitlePrice } from '../src/scraper/generic.js';

test('parseHtml extrai dados de JSON-LD @type Product (incluindo @graph)', () => {
  const html = `
    <html>
      <head>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@graph": [
              { "@type": "WebSite", "name": "Loja X" },
              {
                "@type": "Product",
                "name": "Air Fryer 5L Inox",
                "image": ["https://img.exemplo.com/airfryer.jpg"],
                "offers": {
                  "@type": "Offer",
                  "price": "349.90",
                  "highPrice": "499.90"
                }
              }
            ]
          }
        </script>
      </head>
      <body></body>
    </html>
  `;

  const res = parseHtml(html);
  assert.equal(res.title, 'Air Fryer 5L Inox');
  assert.equal(res.price, 349.9);
  assert.equal(res.old_price, 499.9);
  assert.equal(res.image_url, 'https://img.exemplo.com/airfryer.jpg');
});

test('parseHtml faz fallback para Open Graph e product:price:amount', () => {
  const html = `
    <html>
      <head>
        <meta property="og:title" content="Cafeteira Elétrica" />
        <meta property="og:image" content="https://img.exemplo.com/cafe.png" />
        <meta property="product:price:amount" content="129,90" />
      </head>
      <body></body>
    </html>
  `;

  const res = parseHtml(html);
  assert.equal(res.title, 'Cafeteira Elétrica');
  assert.equal(res.price, 129.9);
  assert.equal(res.old_price, null);
  assert.equal(res.image_url, 'https://img.exemplo.com/cafe.png');
});

test('splitTitlePrice separa preço no final do título (ex: Mercado Livre)', () => {
  const res = splitTitlePrice('The Blend Bourbon Eau De Parfum 100ml O Boticário - R$ 389,90');
  assert.equal(res.title, 'The Blend Bourbon Eau De Parfum 100ml O Boticário');
  assert.equal(res.price, 389.9);

  const semPreco = splitTitlePrice('Fone Bluetooth TWS');
  assert.equal(semPreco.title, 'Fone Bluetooth TWS');
  assert.equal(semPreco.price, null);
});
