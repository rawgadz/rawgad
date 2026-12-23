// build/build-search.js
// Builds data/search-index.json: a small product index for the site-wide search bar (js/search.js).
// Reads data/products.json (written by build-products.js), so it must run after that script.
const fs = require('fs');
const path = require('path');

const ROOT_DIR = process.cwd();
const PRODUCTS_FILE = path.join(ROOT_DIR, 'data', 'products.json');
const OUTPUT_FILE = path.join(ROOT_DIR, 'data', 'search-index.json');
const PRODUCT_HTML_DIR = path.join(ROOT_DIR, 'product');

function clean(str) {
  return String(str == null ? '' : str).replace(/\s+/g, ' ').trim();
}

function variantsOf(p) {
  const out = [];
  for (const t of Array.isArray(p.types) ? p.types : []) {
    const subs = Array.isArray(t.subProducts) ? t.subProducts : [];
    if (subs.length) {
      for (const s of subs) {
        out.push({
          id: s.subProductId || t.subProductId || '',
          typeId: t.subProductId || '',
          name: clean([t.subTitle, s.subTitle].filter(Boolean).join(' - ')),
          price: Number(s.price) || Number(t.price) || 0,
          available: s.available !== false && t.available !== false,
          image: s.subImage || (s.images && s.images[0]) || t.subImage || '',
        });
      }
    } else {
      out.push({
        id: t.subProductId || '',
        typeId: t.subProductId || '',
        name: clean(t.subTitle),
        price: Number(t.price) || 0,
        available: t.available !== false,
        image: t.subImage || (t.images && t.images[0]) || '',
      });
    }
  }
  return out.filter(v => v.name);
}

function build() {
  if (!fs.existsSync(PRODUCTS_FILE)) {
    console.warn('build-search: data/products.json not found, skipping.');
    return;
  }
  const products = JSON.parse(fs.readFileSync(PRODUCTS_FILE, 'utf-8'));
  const seen = new Set();
  const index = [];

  for (const p of products) {
    if (!p || !p.slug || seen.has(p.slug)) continue;
    if (!fs.existsSync(path.join(PRODUCT_HTML_DIR, p.slug + '.html'))) continue;
    seen.add(p.slug);

    const variants = variantsOf(p);
    const availVariants = variants.filter(v => v.available && v.price > 0);
    const prices = (availVariants.length ? availVariants : variants.filter(v => v.price > 0)).map(v => v.price);
    let price = prices.length ? Math.min(...prices) : (Number(p.price) || 0);
    const maxPrice = prices.length ? Math.max(...prices) : price;
    const available = p.available !== false && (variants.length === 0 || variants.some(v => v.available));

    index.push({
      s: p.slug,
      t: clean(p.title),
      d: clean(p.description).slice(0, 220),
      g: clean(p.tags),
      c: p.tab === 'gadget' ? 'Gadgets' : (/steering/i.test(String(p.tags || '')) ? 'Steering Covers' : 'Car Accessories'),
      i: p.imageSrc || (p.images && p.images[0]) || '',
      p: price,
      m: maxPrice,
      a: available,
      v: variants.map(v => ({ id: v.typeId || v.id, n: v.name, p: v.price, a: v.available, i: v.image })),
    });
  }

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(index), 'utf-8');
  console.log(`build-search: wrote ${index.length} products to data/search-index.json`);
}

build();
