// build/build-products.js
const fs = require('fs');
const path = require('path');
const matter = require('gray-matter');
const { marked } = require('marked');
const {
  resolveProductAvailability,
  computeAvailablePriceRange,
} = require('../api/_catalog');

function parseYesNo(val) {
  if (typeof val === 'string' && val.trim().toLowerCase() === 'yes') {
    return 'yes';
  }
  return 'no';
}

function isYes(val) {
  return parseYesNo(val) === 'yes';
}

const ROOT_DIR = process.cwd();
const CONTENT_DIR = path.join(ROOT_DIR, 'content', 'product');
const PRODUCTS_OUTPUT_FILE = path.join(ROOT_DIR, 'data', 'products.json');
const PRICE_OUTPUT_FILE = path.join(ROOT_DIR, 'data', 'price.json');
const HTML_OUTPUT_DIR = path.join(ROOT_DIR, 'product');
const INDEX_HTML_FILE = path.join(ROOT_DIR, 'index.html');
const GADGETS_OUTPUT_FILE = path.join(ROOT_DIR, 'gadgets.html');
const BLOG_DIR = path.join(ROOT_DIR, 'content', 'blog');

function slugify(str) {
  if (typeof str !== 'string') return '';
  return str.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function sanitizeSlug(rawSlug) {
  if (typeof rawSlug !== 'string') return '';
  let cleaned = rawSlug.trim().toLowerCase();
  cleaned = cleaned.replace(/[/\\]/g, '').replace(/\.\.+/g, '');
  cleaned = cleaned.replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned;
}

function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function normalizeId(val) {
  if (val === null || val === undefined || val === '' || val === 'null' || val === '_') return '_';
  const s = String(val).trim();
  return (s === '' || s === 'null' || s === '_') ? '_' : s;
}

function isValidReviewImageUrl(val) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeReviews(rawReviews, context = '') {
  if (rawReviews === undefined || rawReviews === null) return [];
  if (!Array.isArray(rawReviews)) {
    console.warn(`[build-products] Warning: Ignoring non-array "reviews" field${context ? ` in ${context}` : ''}.`);
    return [];
  }

  const validReviews = [];
  for (let i = 0; i < rawReviews.length; i++) {
    const entry = rawReviews[i];
    if (!isValidReviewImageUrl(entry)) {
      console.warn(`[build-products] Warning: Skipping invalid review image URL at reviews[${i}]${context ? ` in ${context}` : ''}: ${JSON.stringify(entry)}`);
      continue;
    }
    validReviews.push(entry.trim());
  }
  return validReviews;
}

function normalizeSubProduct(sub, parentPrice = null, globalAvailable = 'no', contextPrefix = '') {
  if (!sub || typeof sub !== 'object') return null;

  // Variant publishing: include only variants with published: "yes"
  if (parseYesNo(sub.published) !== 'yes') return null;

  const parentGlobalAvailable = (globalAvailable === 'yes' || globalAvailable === true) ? 'yes' : 'no';
  const variantAvailable = parseYesNo(sub.available);
  const effectiveAvailable =
    parentGlobalAvailable === 'yes' &&
    variantAvailable === 'yes';

  const typePrice = (sub.price !== undefined && sub.price !== null && sub.price !== '')
    ? (Number(sub.price) || 0)
    : parentPrice;

  const rawNested = Array.isArray(sub.subProducts)
    ? sub.subProducts
    : (Array.isArray(sub.subproducts)
      ? sub.subproducts
      : (Array.isArray(sub.types) ? sub.types : []));

  const subProducts = rawNested.map((item) => {
    if (!item || typeof item !== 'object') return null;
    if (item.published !== undefined && parseYesNo(item.published) !== 'yes') return null;

    const itemAvailable = item.available !== undefined ? parseYesNo(item.available) : variantAvailable;
    const effectiveSubAvailable = Boolean(effectiveAvailable && itemAvailable === 'yes');

    const itemPrice = (item.price !== undefined && item.price !== null && item.price !== '')
      ? (Number(item.price) || 0)
      : typePrice;

    const nestedImages = Array.isArray(item.images)
      ? item.images.map(img => String(img).trim()).filter(Boolean)
      : (item.subImage || item.imageSrc || item.image ? [String(item.subImage || item.imageSrc || item.image).trim()] : []);

    const extraNestedProps = {};
    for (const [k, v] of Object.entries(item)) {
      if (!['subProductId', 'id', 'subImage', 'images', 'subTitle', 'title', 'available', 'published', 'price'].includes(k)) {
        extraNestedProps[k] = v;
      }
    }

    // Optional multi-attribute choices: list of "Group: Value" strings
    if (Array.isArray(item.options)) {
      extraNestedProps.options = item.options
        .map(o => String(o || ''))
        .map(o => {
          const i = o.indexOf(':');
          if (i < 1) return null;
          const name = o.slice(0, i).trim();
          const value = o.slice(i + 1).trim();
          return name && value ? { name, value } : null;
        })
        .filter(Boolean);
      if (extraNestedProps.options.length === 0) delete extraNestedProps.options;
    } else {
      delete extraNestedProps.options;
    }

    const nestedItem = {
      ...extraNestedProps,
      subProductId: String(item.subProductId || item.id || '').trim(),
      subImage: nestedImages[0] || item.subImage || item.imageSrc || item.image || '',
      images: nestedImages,
      subTitle: item.subTitle || item.title || '',
      available: effectiveSubAvailable
    };
    if (typeof itemPrice === 'number' && !isNaN(itemPrice)) {
      nestedItem.price = itemPrice;
    }
    return nestedItem;
  }).filter(Boolean);

  const typeImages = Array.isArray(sub.images)
    ? sub.images.map(img => String(img).trim()).filter(Boolean)
    : (sub.subImage || sub.imageSrc || sub.image ? [String(sub.subImage || sub.imageSrc || sub.image).trim()] : []);

  const effectiveTypeAvailable = rawNested.length > 0
    ? Boolean(effectiveAvailable && subProducts.some(s => s.available === true))
    : Boolean(effectiveAvailable);

  const extraVariantProps = {};
  for (const [k, v] of Object.entries(sub)) {
    if (!['subProductId', 'id', 'subImage', 'images', 'subTitle', 'title', 'available', 'published', 'price', 'subProducts', 'subproducts', 'types'].includes(k)) {
      extraVariantProps[k] = v;
    }
  }

  const normalized = {
    ...extraVariantProps,
    subProductId: String(sub.subProductId || sub.id || '').trim(),
    subImage: typeImages[0] || sub.subImage || sub.imageSrc || sub.image || '',
    images: typeImages,
    subTitle: sub.subTitle || sub.title || '',
    available: effectiveTypeAvailable
  };

  if (typeof typePrice === 'number' && !isNaN(typePrice)) {
    normalized.price = typePrice;
  }

  if (subProducts.length > 0) {
    normalized.subProducts = subProducts;
  }

  return normalized;
}

// ---------------------------------------------------------------------------
// SEO helpers
// Optional frontmatter fields `seoTitle` and `seoDescription` (editable in
// Pages CMS) override the auto-generated values below.
// ---------------------------------------------------------------------------
const SITE_URL = 'https://www.rawgadz.com';

function productUrl(product) {
  // vercel.json uses cleanUrls, so the live URL has no ".html".
  return `${SITE_URL}/product/${product.slug}`;
}

function cleanText(str) {
  return String(str || '')
    .replace(/Rawgadaz/gi, 'Rawgadz')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateAtWord(str, max) {
  if (str.length <= max) return str;
  const cut = str.slice(0, max + 1);
  const lastSpace = cut.lastIndexOf(' ');
  return cut.slice(0, lastSpace > max * 0.6 ? lastSpace : max)
    .replace(/[\s,–\-|:;(&]+$/, '')
    .replace(/\s+(with|and|for|of|in|the|a|to|&)$/i, '')
    .replace(/[\s,–\-|:;(&]+$/, '');
}

function buildSeoTitle(product) {
  if (product.seoTitle) return cleanText(product.seoTitle);
  const base = cleanText(product.title).replace(/^Rawgadz\s+/i, '');
  const MAX = 60;
  const suffixes = [' Price in BD | Rawgadz', ' | Rawgadz'];
  for (const suffix of suffixes) {
    if (base.length + suffix.length <= MAX) return base + suffix;
  }
  const suffix = ' | Rawgadz';
  return truncateAtWord(base, MAX - suffix.length) + suffix;
}

function buildSeoDescription(product) {
  if (product.seoDescription) return cleanText(product.seoDescription);
  const price = product.priceRange && product.priceRange.min > 0 ? product.priceRange.min : product.price;
  const tail = price > 0
    ? ` Price ৳${price}. Cash on Delivery across Bangladesh.`
    : ' Cash on Delivery across Bangladesh.';
  const MAX = 158;
  let lead = cleanText(product.description || product.title);
  if (!/[.!?]$/.test(lead)) lead += '.';
  if (lead.length + tail.length > MAX) {
    lead = truncateAtWord(lead, MAX - tail.length - 1).replace(/[.!?]?$/, '.');
  }
  return lead + tail;
}

function categoryFor(product) {
  if (product.tab === 'gadget') return { name: 'Gadgets', url: `${SITE_URL}/gadgets` };
  const tags = String(product.tags || '').toLowerCase();
  if (tags.includes('steering')) return { name: 'Steering Covers', url: `${SITE_URL}/car-steering-cover` };
  return { name: 'Car Accessories', url: `${SITE_URL}/car_accessories` };
}

function buildBreadcrumbJsonLd(product) {
  const cat = categoryFor(product);
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: cat.name, item: cat.url },
      { '@type': 'ListItem', position: 3, name: cleanText(product.title), item: productUrl(product) }
    ]
  };
  return JSON.stringify(schema).replace(/</g, '\\u003c');
}

// ---- Topical cluster helpers: blog posts that link to a product, and product FAQs ----
let blogLinkMapCache = null;

// Map of product slug -> blog posts whose body links to /product/<slug>.
function getBlogLinkMap() {
  if (blogLinkMapCache) return blogLinkMapCache;
  const map = new Map();
  if (!fs.existsSync(BLOG_DIR)) { blogLinkMapCache = map; return map; }
  const files = fs.readdirSync(BLOG_DIR).filter(f => f.endsWith('.md'));
  for (const file of files) {
    let parsed;
    try {
      parsed = matter(fs.readFileSync(path.join(BLOG_DIR, file), 'utf-8'));
    } catch (err) {
      console.warn(`[build-products] Skipping blog ${file} for related guides: ${err.message}`);
      continue;
    }
    const { data, content } = parsed;
    if (!data.id || !data.title) continue;
    if (data.published !== undefined && parseYesNo(data.published) === 'no') continue;
    let blogSlug = data.slug ? sanitizeSlug(String(data.slug)) : '';
    if (!blogSlug) blogSlug = slugify(data.title);
    if (!blogSlug) continue;
    const post = {
      slug: blogSlug,
      title: cleanText(String(data.title)),
      excerpt: cleanText(String(data.excerpt || data.summary || '')),
      date: data.date instanceof Date ? data.date.toISOString().slice(0, 10) : String(data.date || '')
    };
    const linked = new Set();
    const re = /(?:https?:\/\/(?:www\.)?rawgadz\.com)?\/product\/([a-z0-9-]+)/gi;
    let m;
    while ((m = re.exec(content || '')) !== null) linked.add(m[1].toLowerCase());
    for (const productSlug of linked) {
      if (!map.has(productSlug)) map.set(productSlug, []);
      map.get(productSlug).push(post);
    }
  }
  for (const posts of map.values()) posts.sort((a, b) => b.date.localeCompare(a.date));
  blogLinkMapCache = map;
  return map;
}

function normalizeFaq(rawFaq) {
  if (!Array.isArray(rawFaq)) return [];
  return rawFaq
    .map(item => ({
      q: cleanText(String((item && (item.q || item.question)) || '')),
      a: String((item && (item.a || item.answer)) || '').trim()
    }))
    .filter(item => item.q && item.a);
}

function buildFaqJsonLd(faq) {
  if (!faq.length) return '';
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map(item => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: cleanText(item.a) }
    }))
  };
  return JSON.stringify(schema).replace(/</g, '\\u003c');
}

function buildFaqSectionHtml(faq) {
  if (!faq.length) return '';
  const items = faq.map(item => `
        <details class="group bg-white border border-neutral-200 rounded-2xl p-5">
          <summary class="cursor-pointer list-none flex items-center justify-between gap-4 font-bold text-neutral-900">
            <h3 class="text-base">${escapeHtml(item.q)}</h3>
            <span class="text-neutral-400 group-open:rotate-45 transition-transform text-xl leading-none">+</span>
          </summary>
          <div class="mt-3 text-sm text-neutral-700 leading-relaxed">${escapeHtml(item.a).replace(/\n+/g, '<br>')}</div>
        </details>`).join('');
  return `
    <section class="mt-16 border-t border-neutral-200 pt-10" aria-label="Frequently Asked Questions">
      <h2 class="text-xl font-black tracking-tight mb-6">Frequently Asked Questions</h2>
      <div class="space-y-3">${items}
      </div>
    </section>`;
}

function buildRelatedGuidesHtml(product) {
  const posts = (getBlogLinkMap().get(String(product.slug).toLowerCase()) || []).slice(0, 6);
  if (!posts.length) return '';
  const cards = posts.map(post => `
        <a href="/blog/${escapeHtml(post.slug)}" class="block bg-white border border-neutral-200 rounded-2xl p-5 hover:border-neutral-400 hover:shadow-sm transition-all">
          <h3 class="font-bold text-neutral-900 leading-snug">${escapeHtml(post.title)}</h3>
          ${post.excerpt ? `<p class="mt-2 text-sm text-neutral-600 leading-relaxed">${escapeHtml(truncateAtWord(post.excerpt, 140))}</p>` : ''}
          <span class="mt-3 inline-block text-xs font-bold uppercase tracking-wider text-neutral-900">Read guide &rarr;</span>
        </a>`).join('');
  return `
    <section class="mt-16 border-t border-neutral-200 pt-10" aria-label="Related guides">
      <h2 class="text-xl font-black tracking-tight mb-6">Related Guides</h2>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">${cards}
      </div>
    </section>`;
}

function buildProductJsonLd(product) {
  const canonicalUrl = productUrl(product);
  const priceRange = product.priceRange || { min: product.price, max: product.price };
  const schemaAvailability = product.available === false
    ? 'https://schema.org/OutOfStock'
    : 'https://schema.org/InStock';

  // Price valid until 31 Dec of next year (recommended by Google for Offer).
  const priceValidUntil = `${new Date().getFullYear() + 1}-12-31`;

  // Real store policy: ৳60 inside Dhaka, ৳90 outside Dhaka (checkout.html);
  // faulty products can be returned within 7 days (product pages).
  const shippingDetails = [
    {
      '@type': 'OfferShippingDetails',
      shippingRate: { '@type': 'MonetaryAmount', value: 60, currency: 'BDT' },
      shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'BD', addressRegion: 'Dhaka' }
    },
    {
      '@type': 'OfferShippingDetails',
      shippingRate: { '@type': 'MonetaryAmount', value: 90, currency: 'BDT' },
      shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'BD' }
    }
  ];
  const returnPolicy = {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'BD',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: 7
  };
  const seller = { '@type': 'Organization', name: 'Rawgadz', url: `${SITE_URL}/` };

  const commonOffer = {
    priceCurrency: 'BDT',
    availability: schemaAvailability,
    itemCondition: 'https://schema.org/NewCondition',
    url: canonicalUrl,
    seller
  };

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: cleanText(product.title),
    description: cleanText(product.description || product.title),
    image: Array.isArray(product.images) && product.images.length > 0 ? product.images : (product.imageSrc ? [product.imageSrc] : []),
    sku: String(product.id),
    brand: { '@type': 'Brand', name: 'Rawgadz' },
    category: categoryFor(product).name,
    url: canonicalUrl,
    offers: priceRange.min !== priceRange.max
      ? {
          '@type': 'AggregateOffer',
          lowPrice: priceRange.min,
          highPrice: priceRange.max,
          offerCount: Array.isArray(product.types) && product.types.length > 0 ? product.types.length : 1,
          ...commonOffer
        }
      : {
          '@type': 'Offer',
          // Use the computed (available-variant) price so schema matches what the page shows.
          price: priceRange.min > 0 ? priceRange.min : product.price,
          priceValidUntil,
          ...commonOffer,
          shippingDetails,
          hasMerchantReturnPolicy: returnPolicy
        }
  };
  return JSON.stringify(schema).replace(/</g, '\\u003c');
}

function generateStandaloneProductHTML(rawProduct) {
  const product = resolveProductAvailability(rawProduct);
  const types = Array.isArray(product.types) ? product.types : [];

  const initialTypeIdx = types.length > 0
    ? Math.max(0, types.findIndex(t => t.available !== false))
    : 0;
  const firstType = types.length > 0 ? types[initialTypeIdx] : null;

  const firstTypeSubs = (firstType && Array.isArray(firstType.subProducts)) ? firstType.subProducts : [];
  const initialSubIdx = firstTypeSubs.length > 0
    ? Math.max(0, firstTypeSubs.findIndex(s => s.available !== false))
    : 0;
  const firstSub = firstTypeSubs.length > 0 ? firstTypeSubs[initialSubIdx] : null;

  const initialImage = firstSub?.images?.[0] || firstSub?.subImage || firstType?.images?.[0] || firstType?.subImage || product.images?.[0] || product.imageSrc;

  const tagsHtml = product.tags
    ? product.tags.split(',').map(tag => `<span class="bg-neutral-100 text-neutral-800 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider border border-neutral-200">${escapeHtml(tag.trim())}</span>`).join('\n             ')
    : '';

  const isGadget = product.tab === 'gadget';
  const catalogLink = isGadget ? '../gadgets.html' : '../index.html#shop';
  const catalogName = isGadget ? 'Gadgets' : 'Shop';

  const sanitizedProductJson = JSON.stringify(product).replace(/</g, '\\u003c');
  const jsonLd = buildProductJsonLd(product);
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(product);
  const faqItems = normalizeFaq(product.faq);
  const faqJsonLd = buildFaqJsonLd(faqItems);
  const seoTitle = buildSeoTitle(product);
  const seoDescription = buildSeoDescription(product);
  const canonicalUrl = productUrl(product);
  const displayTitle = cleanText(product.title);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${escapeHtml(seoTitle)}</title>
  <meta name="description" content="${escapeHtml(seoDescription)}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:site_name" content="Rawgadz">
  <meta property="og:title" content="${escapeHtml(seoTitle)}">
  <meta property="og:description" content="${escapeHtml(seoDescription)}">
  <meta property="og:image" content="${escapeHtml(initialImage || '')}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="product">
  <meta property="product:price:amount" content="${escapeHtml(String((product.priceRange && product.priceRange.min > 0) ? product.priceRange.min : (product.price || '')))}">
  <meta property="product:price:currency" content="BDT">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(seoTitle)}">
  <meta name="twitter:description" content="${escapeHtml(seoDescription)}">
  <meta name="twitter:image" content="${escapeHtml(initialImage || '')}">
  <script type="application/ld+json">${jsonLd}</script>
  <script type="application/ld+json">${breadcrumbJsonLd}</script>${faqJsonLd ? `
  <script type="application/ld+json">${faqJsonLd}</script>` : ''}
  <script src="/js/favicon.js" defer></script>
  <script src="/js/search.js" defer></script>
  <script src="https://cdn.tailwindcss.com"></script>
  <script defer src="https://cdn.jsdelivr.net/npm/alpinejs@3.x.x/dist/cdn.min.js"></script>
  <script src="/js/stock.js"></script>
  <script src="/js/meta-pixel.js"></script>

  <style>
    [x-cloak] { display: none !important; }
    .no-scrollbar::-webkit-scrollbar { display: none; }
    .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
  </style>
</head>
<body class="bg-[#FBFBFB] text-neutral-900 font-sans antialiased selection:bg-black selection:text-white pb-20">

  <!-- Sticky Navbar -->
  <header class="sticky top-0 z-40 bg-white/80 backdrop-blur-md border-b border-neutral-200">
    <div class="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
      <a href="${catalogLink}" class="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-neutral-500 hover:text-black transition-colors">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
        Back to ${catalogName}
      </a>
      <a href="/" class="font-black text-lg tracking-wider text-black uppercase hover:opacity-80 transition-opacity">Rawgadz</a>
      <div class="flex items-center gap-1">
      <div data-rg-search="compact" class="flex items-center"></div>
      <a href="/checkout" class="relative p-2 text-neutral-700 hover:text-black transition-colors" x-data="{ count: 0 }" x-init="count = Object.values(JSON.parse(localStorage.getItem('main_store_cart') || '{}')).reduce((a, b) => a + (b.quantity || 1), 0); window.addEventListener('cart-update-main_store_cart', () => { count = Object.values(JSON.parse(localStorage.getItem('main_store_cart') || '{}')).reduce((a, b) => a + (b.quantity || 1), 0); });">
        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"></path></svg>
        <span x-show="count > 0" x-text="count" class="absolute top-1 right-1 bg-black text-white text-[10px] font-black w-4 h-4 rounded-full flex items-center justify-center"></span>
      </a>
      </div>
    </div>
  </header>

  <!-- Product Container -->
  <main class="max-w-6xl mx-auto px-4 pt-8" x-data="productPage">
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
      
      <!-- Gallery Column -->
      <div class="lg:col-span-7">
        <div class="sticky top-24">
          <div class="aspect-square bg-neutral-100 rounded-3xl overflow-hidden border border-neutral-200 mb-4 shadow-sm relative">
            <img :src="currentImage" :alt="activeVariantTitle" class="w-full h-full object-cover">

            <template x-if="isOutOfStock">
              <span class="absolute top-4 right-4 z-10 bg-rose-600 text-white text-xs font-black uppercase tracking-wider px-3 py-1.5 rounded-full shadow-md">
                Out of Stock
              </span>
            </template>
            
            <template x-if="currentVariantImages.length > 1">
              <div class="absolute inset-x-4 top-1/2 -translate-y-1/2 flex justify-between pointer-events-none">
                <button @click="prevGalleryImage" class="pointer-events-auto w-10 h-10 rounded-full bg-white/90 shadow-md flex items-center justify-center text-black hover:bg-white transition-all">
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path></svg>
                </button>
                <button @click="nextGalleryImage" class="pointer-events-auto w-10 h-10 rounded-full bg-white/90 shadow-md flex items-center justify-center text-black hover:bg-white transition-all">
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path></svg>
                </button>
              </div>
            </template>
          </div>

          <!-- Thumbnails -->
          <div class="flex gap-2 overflow-x-auto no-scrollbar py-1" x-show="currentVariantImages.length > 1">
            <template x-for="(img, idx) in currentVariantImages" :key="idx">
              <button @click="selectedGalleryImage = img" class="w-16 h-16 rounded-xl overflow-hidden border-2 transition-all flex-shrink-0" :class="currentImage === img ? 'border-black' : 'border-transparent opacity-60 hover:opacity-100'">
                <img :src="img" class="w-full h-full object-cover">
              </button>
            </template>
          </div>
        </div>
      </div>

      <!-- Info Column -->
      <div class="lg:col-span-5 flex flex-col justify-between">
        <div>
          <div class="flex flex-wrap gap-2 mb-3">${tagsHtml}</div>
          <h1 class="text-2xl md:text-3xl font-black tracking-tight text-neutral-900 mb-2" x-text="product.title">${escapeHtml(displayTitle)}</h1>
          
          <div class="flex items-baseline gap-3 mb-6">
            <span class="text-3xl font-black text-black">৳<span x-text="currentPrice"></span></span>
            <!-- Stock Status Badge -->
            <span class="text-[11px] font-black uppercase px-2.5 py-1 rounded-full border"
              :class="{
                'bg-emerald-50 text-emerald-700 border-emerald-200': stockStatus === 'in_stock',
                'bg-rose-50 text-rose-700 border-rose-200': stockStatus === 'out_of_stock'
              }"
              x-text="stockStatus === 'in_stock' ? 'In Stock' : 'Out of Stock'">
            </span>
          </div>

          <!-- Type Selection -->
          <template x-if="product.types && product.types.length > 0">
            <div class="mb-6">
              <label class="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-2.5">
                <span x-text="(product.typeLabel || 'Type') + ':'"></span> <span class="text-black font-black" x-text="selectedType?.subTitle"></span>
              </label>
              <div class="flex flex-wrap gap-2.5">
                <template x-for="(type, tIdx) in product.types" :key="tIdx">
                  <button
                    type="button"
                    @click="selectType(tIdx)"
                    class="px-4 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer"
                    :class="selectedTypeIndex === tIdx
                      ? (type.available === false ? 'border-rose-600 bg-rose-50 text-neutral-700 ring-1 ring-rose-600' : 'border-black bg-black text-white')
                      : (type.available === false ? 'border-neutral-200 bg-neutral-100 text-neutral-400 opacity-75 hover:border-neutral-400' : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400')"
                  >
                    <span :class="type.available === false ? 'line-through' : ''" x-text="type.subTitle"></span>
                    <template x-if="type.available === false">
                      <span class="bg-rose-100 text-rose-700 border border-rose-200 text-[9px] font-black uppercase px-1.5 py-0.5 rounded">Out of Stock</span>
                    </template>
                  </button>
                </template>
              </div>
            </div>
          </template>

          <!-- Multi-attribute Option Selection (subProducts with options) -->
          <template x-if="optionGroups.length > 0">
            <div>
              <template x-for="group in optionGroups" :key="group.name">
                <div class="mb-6">
                  <label class="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-2.5">
                    <span x-text="group.name + ':'"></span> <span class="text-black font-black" x-text="currentOptionValue(group.name)"></span>
                  </label>
                  <div class="flex flex-wrap gap-2.5">
                    <template x-for="val in group.values" :key="group.name + val">
                      <button
                        type="button"
                        @click="selectOption(group.name, val)"
                        class="px-4 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer"
                        :class="currentOptionValue(group.name) === val
                          ? (optionValueAvailable(group.name, val) ? 'border-black bg-black text-white' : 'border-rose-600 bg-rose-50 text-neutral-700 ring-1 ring-rose-600')
                          : (optionValueAvailable(group.name, val) ? 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400' : 'border-neutral-200 bg-neutral-100 text-neutral-400 opacity-75 hover:border-neutral-400')"
                      >
                        <template x-if="swatchColor(val)">
                          <span class="w-3.5 h-3.5 rounded-full border border-neutral-300 shrink-0" :style="'background:' + swatchColor(val)"></span>
                        </template>
                        <span :class="optionValueAvailable(group.name, val) ? '' : 'line-through'" x-text="val"></span>
                      </button>
                    </template>
                  </div>
                </div>
              </template>
            </div>
          </template>

          <!-- SubProduct Selection -->
          <template x-if="optionGroups.length === 0 && selectedType && selectedType.subProducts && selectedType.subProducts.length > 0">
            <div class="mb-6">
              <label class="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-2.5">
                Option: <span class="text-black font-black" x-text="selectedSubProduct?.subTitle"></span>
              </label>
              <div class="flex flex-wrap gap-2.5">
                <template x-for="(sub, sIdx) in selectedType.subProducts" :key="sIdx">
                  <button
                    type="button"
                    @click="selectSubProduct(sIdx)"
                    class="px-4 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer"
                    :class="selectedSubProductIndex === sIdx
                      ? (sub.available === false ? 'border-rose-600 bg-rose-50 text-neutral-700 ring-1 ring-rose-600' : 'border-black bg-black text-white')
                      : (sub.available === false ? 'border-neutral-200 bg-neutral-100 text-neutral-400 opacity-75 hover:border-neutral-400' : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400')"
                  >
                    <span :class="sub.available === false ? 'line-through' : ''" x-text="sub.subTitle"></span>
                    <template x-if="sub.available === false">
                      <span class="bg-rose-100 text-rose-700 border border-rose-200 text-[9px] font-black uppercase px-1.5 py-0.5 rounded">Out of Stock</span>
                    </template>
                  </button>
                </template>
              </div>
            </div>
          </template>

          <!-- Action Buttons (Desktop) -->
          <div class="hidden sm:block space-y-3 pt-4 border-t border-neutral-200">
            <div class="flex flex-wrap sm:flex-nowrap gap-3">
              <div class="flex items-center border border-neutral-300 rounded-xl bg-white overflow-hidden" :class="isOutOfStock ? 'opacity-50 pointer-events-none' : ''">
                <button type="button" @click="updateCart(inCartQuantity - 1)" :disabled="isOutOfStock" class="px-3.5 py-3 hover:bg-neutral-100 disabled:cursor-not-allowed transition-colors font-bold text-neutral-600">-</button>
                <span class="w-10 text-center font-black text-sm" x-text="inCartQuantity"></span>
                <button type="button" @click="updateCart(inCartQuantity + 1)" :disabled="isOutOfStock" class="px-3.5 py-3 hover:bg-neutral-100 disabled:cursor-not-allowed transition-colors font-bold text-neutral-600">+</button>
              </div>
              <button
                type="button"
                @click="updateCart(inCartQuantity + 1)"
                :disabled="isOutOfStock"
                class="flex-1 font-bold py-3.5 px-4 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm uppercase tracking-wider transition-all border"
                :class="isOutOfStock ? 'bg-neutral-100 text-neutral-400 border-neutral-200 cursor-not-allowed' : 'bg-white hover:bg-neutral-100 text-black border-black cursor-pointer'"
              >
                <span x-text="isOutOfStock ? 'Out of Stock' : 'Add to Cart'"></span>
              </button>
              <button
                type="button"
                @click="buyNow"
                :disabled="isOutOfStock"
                class="flex-1 font-bold py-3.5 px-4 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm uppercase tracking-wider transition-all"
                :class="isOutOfStock ? 'bg-neutral-200 text-neutral-500 cursor-not-allowed' : 'bg-black hover:bg-neutral-800 text-white cursor-pointer'"
              >
                <span x-text="isOutOfStock ? 'Out of Stock' : 'Buy Now'"></span>
              </button>
            </div>
          </div>

          <!-- Action Buttons (Mobile Floating Bottom Bar) -->
          <div class="sm:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-neutral-200 p-4 z-50 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] pb-6">
            <div class="flex gap-3">
              <div class="flex items-center border border-neutral-300 rounded-xl bg-white overflow-hidden shrink-0" :class="isOutOfStock ? 'opacity-50 pointer-events-none' : ''">
                <button type="button" @click="updateCart(inCartQuantity - 1)" :disabled="isOutOfStock" class="px-3.5 py-3 hover:bg-neutral-100 disabled:cursor-not-allowed transition-colors font-bold text-neutral-600">-</button>
                <span class="w-10 text-center font-black text-sm" x-text="inCartQuantity || 1"></span>
                <button type="button" @click="updateCart(inCartQuantity + 1)" :disabled="isOutOfStock" class="px-3.5 py-3 hover:bg-neutral-100 disabled:cursor-not-allowed transition-colors font-bold text-neutral-600">+</button>
              </div>
              <button
                type="button"
                @click="updateCart(inCartQuantity + 1)"
                :disabled="isOutOfStock"
                class="flex-1 font-bold py-3 px-2 rounded-xl flex items-center justify-center gap-2 text-xs uppercase tracking-wider transition-all border"
                :class="isOutOfStock ? 'bg-neutral-100 text-neutral-400 border-neutral-200 cursor-not-allowed' : 'bg-white hover:bg-neutral-100 text-black border-black cursor-pointer'"
              >
                <span x-text="isOutOfStock ? 'Out of Stock' : 'Add to Cart'"></span>
              </button>
              <button
                type="button"
                @click="buyNow"
                :disabled="isOutOfStock"
                class="flex-1 font-bold py-3 px-2 rounded-xl flex items-center justify-center gap-2 text-xs uppercase tracking-wider transition-all"
                :class="isOutOfStock ? 'bg-neutral-200 text-neutral-500 cursor-not-allowed' : 'bg-black hover:bg-neutral-800 text-white cursor-pointer'"
              >
                <span x-text="isOutOfStock ? 'Out of Stock' : 'Buy Now'"></span>
              </button>
            </div>
          </div>

          <div class="mt-8 text-neutral-600 text-sm leading-relaxed" x-text="product.description">${escapeHtml(cleanText(product.description))}</div>
        </div>
      </div>
    </div>

    <!-- Customer Reviews Section -->
    ${Array.isArray(product.reviews) && product.reviews.length > 0 ? `<section class="mt-16 border-t border-neutral-200 pt-10" aria-label="Customer Reviews">
      <div class="flex items-center justify-between gap-4 mb-6">
        <div>
          <h2 class="text-xl font-black tracking-tight text-neutral-900">Customer Reviews</h2>
          <p class="text-xs text-neutral-500 mt-1" x-text="reviewImages.length + (reviewImages.length === 1 ? ' review photo' : ' review photos')"></p>
        </div>
        <div class="flex items-center gap-2" x-show="reviewImages.length > 1">
          <button
            type="button"
            @click="prevReview()"
            aria-label="Previous review image"
            class="w-10 h-10 rounded-full bg-white border border-neutral-200 shadow-sm flex items-center justify-center text-neutral-900 hover:bg-neutral-100 hover:border-neutral-300 transition-all cursor-pointer"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path></svg>
          </button>
          <button
            type="button"
            @click="nextReview()"
            aria-label="Next review image"
            class="w-10 h-10 rounded-full bg-white border border-neutral-200 shadow-sm flex items-center justify-center text-neutral-900 hover:bg-neutral-100 hover:border-neutral-300 transition-all cursor-pointer"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path></svg>
          </button>
        </div>
      </div>

      <div class="relative">
        <div
          x-ref="reviewsTrack"
          @scroll.passive="onReviewsScroll()"
          class="flex gap-4 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar pb-2"
          style="touch-action: pan-x pan-y;"
        >
          <template x-for="(img, idx) in reviewImages" :key="idx">
            <div
              data-review-slide
              class="w-[82%] sm:w-[46%] lg:w-[31.5%] flex-shrink-0 snap-start"
            >
              <button
                type="button"
                @click="openReviewLightbox(idx)"
                class="w-full h-72 sm:h-80 bg-white rounded-2xl border border-neutral-200 shadow-sm overflow-hidden flex items-center justify-center p-2 hover:border-neutral-400 transition-all cursor-pointer group"
                :aria-label="'View customer review ' + (idx + 1)"
              >
                <img
                  :src="img"
                  :alt="product.title + ' customer review ' + (idx + 1)"
                  loading="lazy"
                  class="max-w-full max-h-full w-auto h-auto object-contain rounded-xl transition-transform duration-300 group-hover:scale-[1.02]"
                >
              </button>
            </div>
          </template>
        </div>

        <!-- Pagination Dots -->
        <div class="flex items-center justify-center gap-1.5 mt-4" x-show="reviewImages.length > 1">
          <template x-for="(img, idx) in reviewImages" :key="'dot-' + idx">
            <button
              type="button"
              @click="scrollToReview(idx)"
              :aria-label="'Go to review ' + (idx + 1)"
              class="h-1.5 rounded-full transition-all duration-300 cursor-pointer"
              :class="activeReviewIndex === idx ? 'w-6 bg-black' : 'w-1.5 bg-neutral-300 hover:bg-neutral-400'"
            ></button>
          </template>
        </div>
      </div>

      <!-- Review Lightbox Modal -->
      <div
        x-cloak
        x-show="lightboxReviewIndex !== null"
        x-transition.opacity
        @keydown.escape.window="closeReviewLightbox()"
        @click.self="closeReviewLightbox()"
        class="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Customer review image preview"
      >
        <button
          type="button"
          @click="closeReviewLightbox()"
          aria-label="Close preview"
          class="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/90 text-black flex items-center justify-center hover:bg-white transition-all cursor-pointer"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
        </button>
        <button
          type="button"
          x-show="reviewImages.length > 1"
          @click="prevLightboxReview()"
          aria-label="Previous review image"
          class="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 text-black flex items-center justify-center hover:bg-white transition-all cursor-pointer"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path></svg>
        </button>
        <img
          x-show="lightboxReviewIndex !== null"
          :src="lightboxReviewIndex !== null ? reviewImages[lightboxReviewIndex] : ''"
          :alt="product.title + ' customer review'"
          class="max-w-[90vw] max-h-[85vh] w-auto h-auto object-contain rounded-2xl shadow-2xl"
        >
        <button
          type="button"
          x-show="reviewImages.length > 1"
          @click="nextLightboxReview()"
          aria-label="Next review image"
          class="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 text-black flex items-center justify-center hover:bg-white transition-all cursor-pointer"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path></svg>
        </button>
      </div>
    </section>` : ''}

    <!-- Long Content Section -->
    <div class="mt-16 border-t border-neutral-200 pt-10" x-show="product.content">
      <h2 class="text-xl font-black tracking-tight mb-6">Product Details</h2>
      <div class="prose max-w-none text-neutral-700 bg-white p-6 md:p-8 rounded-2xl border border-neutral-200" x-html="product.content">${product.content || ''}</div>
    </div>
${buildFaqSectionHtml(faqItems)}
${buildRelatedGuidesHtml(product)}
  </main>

  <script>
    (function() {
      const pageProduct = ${sanitizedProductJson};
      if (window.RawgadStock && typeof window.RawgadStock.registerProduct === 'function') {
        window.RawgadStock.registerProduct(pageProduct);
      }
      if (window.RawgadzPixel) {
        window.RawgadzPixel.trackViewContent(pageProduct);
      }
      document.addEventListener('alpine:init', () => {
        Alpine.data('productPage', () => ({
          product: pageProduct,
          selectedTypeIndex: ${initialTypeIdx},
          selectedSubProductIndex: ${initialSubIdx},
          selectedGalleryImage: null,
          activeReviewIndex: 0,
          lightboxReviewIndex: null,
          inCartQuantity: 0,
          availabilityMap: {},

          init() {
            try {
              const vParam = new URLSearchParams(window.location.search).get('v');
              if (vParam && Array.isArray(this.product.types)) {
                const vIdx = this.product.types.findIndex(t => t && t.subProductId === vParam);
                if (vIdx >= 0) { this.selectedTypeIndex = vIdx; this.selectedSubProductIndex = 0; }
              }
            } catch (e) {}
            this.ensureValidSelection();
            this.syncCart();
            this.loadAvailability();
            if (window.RawgadzPixel) {
              window.RawgadzPixel.trackViewContent(this.product, {
                contentId: this.getCartKey(),
                price: this.currentPrice,
                contentName: this.product.title
              });
            }
            window.addEventListener('storage', () => this.syncCart());
            window.addEventListener('cart-update-main_store_cart', () => this.syncCart());
            window.addEventListener('rawgad-stock-updated', () => this.loadAvailability());
          },

          ensureValidSelection() {
            if (Array.isArray(this.product.types) && this.product.types.length > 0) {
              const curType = this.product.types[this.selectedTypeIndex];
              if (!curType || curType.available === false) {
                const availIdx = this.product.types.findIndex(t => t.available !== false);
                if (availIdx >= 0) this.selectedTypeIndex = availIdx;
              }
              const activeType = this.product.types[this.selectedTypeIndex];
              if (activeType && Array.isArray(activeType.subProducts) && activeType.subProducts.length > 0) {
                const curSub = activeType.subProducts[this.selectedSubProductIndex];
                if (!curSub || curSub.available === false) {
                  const availSubIdx = activeType.subProducts.findIndex(s => s.available !== false);
                  if (availSubIdx >= 0) this.selectedSubProductIndex = availSubIdx;
                }
              }
            }
          },

          loadAvailability() {
            if (window.RawgadStock) {
              this.availabilityMap = window.RawgadStock.getProductAvailabilityMap(this.product.id) || {};
            }
          },

          get selectedType() {
            if (!this.product.types || this.product.types.length === 0) return null;
            return this.product.types[this.selectedTypeIndex] || this.product.types[0];
          },

          get selectedSubProduct() {
            const type = this.selectedType;
            if (!type || !type.subProducts || type.subProducts.length === 0) return null;
            return type.subProducts[this.selectedSubProductIndex] || type.subProducts[0];
          },

          get activeVariantTitle() {
            const type = this.selectedType;
            const sub = this.selectedSubProduct;
            if (type && sub) return type.subTitle + ' - ' + sub.subTitle;
            if (type) return type.subTitle;
            return this.product.title;
          },

          get currentVariantImages() {
            if (this.selectedSubProduct && Array.isArray(this.selectedSubProduct.images) && this.selectedSubProduct.images.length > 1) {
              return this.selectedSubProduct.images;
            }
            if (this.selectedType && Array.isArray(this.selectedType.images) && this.selectedType.images.length > 1) {
              return this.selectedType.images;
            }

            const variantImg = this.selectedSubProduct?.subImage || this.selectedSubProduct?.images?.[0]
              || this.selectedType?.subImage || this.selectedType?.images?.[0];

            const prodImages = Array.isArray(this.product.images) && this.product.images.length > 0
              ? this.product.images
              : (this.product.imageSrc ? [this.product.imageSrc] : []);

            if (variantImg) {
              const combined = [variantImg];
              for (const img of prodImages) {
                if (!combined.includes(img)) {
                  combined.push(img);
                }
              }
              if (combined.length > 1) return combined;
            }

            if (prodImages.length > 0) return prodImages;
            return variantImg ? [variantImg] : [];
          },

          get currentImage() {
            if (this.selectedGalleryImage && this.currentVariantImages.includes(this.selectedGalleryImage)) return this.selectedGalleryImage;
            return this.currentVariantImages[0] || this.product.imageSrc;
          },

          get currentPrice() {
            if (this.selectedSubProduct && typeof this.selectedSubProduct.price === 'number') return this.selectedSubProduct.price;
            if (this.selectedType && typeof this.selectedType.price === 'number') return this.selectedType.price;
            return Number(this.product.price) || 0;
          },

          get itemInStock() {
            if (this.product.available === false) return false;
            const type = this.selectedType;
            if (type && type.available === false) return false;
            const sub = this.selectedSubProduct;
            if (sub && sub.available === false) return false;
            const typeId = type ? String(type.subProductId || type.id) : '_';
            const subId = sub ? String(sub.subProductId || sub.id) : '_';
            if (window.RawgadStock && typeof window.RawgadStock.isItemAvailable === 'function') {
              return window.RawgadStock.isItemAvailable(this.product.id, typeId, subId);
            }
            return true;
          },

          get stockStatus() {
            return this.itemInStock ? 'in_stock' : 'out_of_stock';
          },

          get isOutOfStock() {
            return !this.itemInStock;
          },

          get optionGroups() {
            const type = this.selectedType;
            const subs = (type && Array.isArray(type.subProducts)) ? type.subProducts : [];
            if (!subs.some(s => Array.isArray(s.options) && s.options.length > 0)) return [];
            const groups = [];
            for (const s of subs) {
              for (const o of (s.options || [])) {
                let g = groups.find(x => x.name === o.name);
                if (!g) { g = { name: o.name, values: [] }; groups.push(g); }
                if (!g.values.includes(o.value)) g.values.push(o.value);
              }
            }
            return groups;
          },

          optionsOf(sub) {
            const map = {};
            for (const o of ((sub && sub.options) || [])) map[o.name] = o.value;
            return map;
          },

          currentOptionValue(name) {
            return this.optionsOf(this.selectedSubProduct)[name] || '';
          },

          findSubIndex(wanted, onlyAvailable) {
            const subs = this.selectedType ? (this.selectedType.subProducts || []) : [];
            return subs.findIndex(s => {
              if (onlyAvailable && s.available === false) return false;
              const m = this.optionsOf(s);
              return Object.keys(wanted).every(k => m[k] === wanted[k]);
            });
          },

          optionValueAvailable(name, value) {
            const wanted = { ...this.optionsOf(this.selectedSubProduct), [name]: value };
            return this.findSubIndex(wanted, true) >= 0;
          },

          selectOption(name, value) {
            const wanted = { ...this.optionsOf(this.selectedSubProduct), [name]: value };
            let idx = this.findSubIndex(wanted, true);
            if (idx < 0) idx = this.findSubIndex(wanted, false);
            if (idx < 0) idx = this.findSubIndex({ [name]: value }, true);
            if (idx < 0) idx = this.findSubIndex({ [name]: value }, false);
            if (idx >= 0) this.selectSubProduct(idx);
          },

          swatchColor(value) {
            const map = { purple: '#c7b3e6', blue: '#a9c6ea', black: '#1f1f1f', white: '#ffffff', red: '#d63a3a', green: '#4c8a5a', grey: '#9e9e9e', gray: '#9e9e9e', brown: '#8b5a3c', pink: '#f4b6c8', yellow: '#f2d14b', orange: '#f29a3b' };
            return map[String(value || '').trim().toLowerCase()] || '';
          },

          selectType(index) {
            const idx = Number(index) || 0;
            const targetType = this.product.types && this.product.types[idx];
            if (!targetType) return;
            this.selectedTypeIndex = idx;
            if (Array.isArray(targetType.subProducts) && targetType.subProducts.length > 0) {
              const firstAvailSub = targetType.subProducts.findIndex(s => s.available !== false);
              this.selectedSubProductIndex = firstAvailSub >= 0 ? firstAvailSub : 0;
            } else {
              this.selectedSubProductIndex = 0;
            }
            this.selectedGalleryImage = null;
            this.syncCart();
          },

          selectSubProduct(index) {
            const idx = Number(index) || 0;
            const type = this.selectedType;
            const targetSub = type && type.subProducts && type.subProducts[idx];
            if (!targetSub) return;
            this.selectedSubProductIndex = idx;
            this.selectedGalleryImage = null;
            this.syncCart();
          },

          prevGalleryImage() {
            const imgs = this.currentVariantImages;
            if (!imgs || imgs.length <= 1) return;
            const idx = imgs.indexOf(this.currentImage);
            this.selectedGalleryImage = imgs[(idx <= 0 ? imgs.length - 1 : idx - 1)];
          },

          nextGalleryImage() {
            const imgs = this.currentVariantImages;
            if (!imgs || imgs.length <= 1) return;
            const idx = imgs.indexOf(this.currentImage);
            this.selectedGalleryImage = imgs[(idx === -1 || idx >= imgs.length - 1 ? 0 : idx + 1)];
          },

          get reviewImages() {
            return Array.isArray(this.product.reviews) ? this.product.reviews : [];
          },

          scrollToReview(index) {
            const track = this.$refs.reviewsTrack;
            const count = this.reviewImages.length;
            if (!track || count === 0) return;
            const targetIdx = ((index % count) + count) % count;
            this.activeReviewIndex = targetIdx;
            const slides = track.querySelectorAll('[data-review-slide]');
            const targetSlide = slides[targetIdx];
            if (targetSlide) {
              track.scrollTo({
                left: targetSlide.offsetLeft - track.offsetLeft,
                behavior: 'smooth'
              });
            }
          },

          prevReview() {
            if (this.reviewImages.length <= 1) return;
            const track = this.$refs.reviewsTrack;
            if (track && track.scrollLeft <= 4) {
              this.scrollToReview(this.reviewImages.length - 1);
              return;
            }
            this.scrollToReview(this.activeReviewIndex - 1);
          },

          nextReview() {
            if (this.reviewImages.length <= 1) return;
            const track = this.$refs.reviewsTrack;
            if (track && track.scrollLeft + track.clientWidth >= track.scrollWidth - 4) {
              this.scrollToReview(0);
              return;
            }
            this.scrollToReview(this.activeReviewIndex + 1);
          },

          onReviewsScroll() {
            const track = this.$refs.reviewsTrack;
            if (!track) return;
            const slides = track.querySelectorAll('[data-review-slide]');
            if (!slides.length) return;
            const scrollLeft = track.scrollLeft;
            let closestIdx = 0;
            let minDist = Infinity;
            slides.forEach((slide, idx) => {
              const dist = Math.abs((slide.offsetLeft - track.offsetLeft) - scrollLeft);
              if (dist < minDist) {
                minDist = dist;
                closestIdx = idx;
              }
            });
            this.activeReviewIndex = closestIdx;
          },

          openReviewLightbox(index) {
            if (index >= 0 && index < this.reviewImages.length) {
              this.lightboxReviewIndex = index;
            }
          },

          closeReviewLightbox() {
            this.lightboxReviewIndex = null;
          },

          prevLightboxReview() {
            const count = this.reviewImages.length;
            if (count <= 1 || this.lightboxReviewIndex === null) return;
            this.lightboxReviewIndex = (this.lightboxReviewIndex - 1 + count) % count;
          },

          nextLightboxReview() {
            const count = this.reviewImages.length;
            if (count <= 1 || this.lightboxReviewIndex === null) return;
            this.lightboxReviewIndex = (this.lightboxReviewIndex + 1) % count;
          },

          getCartKey() {
            const type = this.selectedType;
            const sub = this.selectedSubProduct;
            const pId = this.product.id;
            const tId = type ? String(type.subProductId || type.id) : '_';
            const sId = sub ? String(sub.subProductId || sub.id) : '_';
            return pId + ':::' + tId + ':::' + sId;
          },

          getCart() { try { return JSON.parse(localStorage.getItem('main_store_cart')) || {}; } catch (e) { return {}; } },

          setCart(cart) {
            try {
              localStorage.setItem('main_store_cart', JSON.stringify(cart));
              window.dispatchEvent(new Event('cart-update-main_store_cart'));
              return true;
            } catch (e) {
              console.error('Failed to save cart:', e);
              return false;
            }
          },

          syncCart() {
            const key = this.getCartKey();
            const cart = this.getCart();
            const item = cart[key];
            this.inCartQuantity = (item && item.quantity) ? item.quantity : 0;
          },

          updateCart(newQty) {
            if (newQty < 0) return;
            if (this.isOutOfStock && newQty > 0) return;

            const key = this.getCartKey();
            const type = this.selectedType;
            const sub = this.selectedSubProduct;
            const cart = this.getCart();
            const prevQty = (cart[key] && Number(cart[key].quantity)) ? Number(cart[key].quantity) : 0;

            if (newQty === 0) {
              delete cart[key];
            } else {
              let titleSuffix = '';
              if (type && sub) titleSuffix = ' (' + type.subTitle + ' - ' + sub.subTitle + ')';
              else if (type) titleSuffix = ' (' + type.subTitle + ')';

              const typeId = type ? String(type.subProductId || type.id) : null;
              const subProductId = sub ? String(sub.subProductId || sub.id) : null;
              const itemName = sub ? sub.subTitle : (type ? type.subTitle : this.product.title);

              cart[key] = {
                cartKey: key,
                id: this.product.id,
                typeId: typeId,
                subProductId: subProductId,
                name: itemName,
                title: this.product.title + titleSuffix,
                price: this.currentPrice,
                imageSrc: this.currentImage,
                quantity: newQty
              };
            }
            const saved = this.setCart(cart);
            this.syncCart();
            if (saved && newQty > prevQty && cart[key] && window.RawgadzPixel) {
              window.RawgadzPixel.trackAddToCart(cart[key], newQty - prevQty);
            }
          },

          buyNow() {
            if (this.isOutOfStock) return;
            if (this.inCartQuantity === 0) this.updateCart(1);
            if (this.inCartQuantity > 0) window.location.href = '../checkout.html';
          }
        }));
      });
    })();
  </script>
</body>
</html>`;
}

function generateProductJson() {
  if (!fs.existsSync(CONTENT_DIR)) {
    console.error(`[build-products] Error: Directory ${CONTENT_DIR} does not exist.`);
    process.exit(1);
  }

  const files = fs.readdirSync(CONTENT_DIR).filter(file => file.endsWith('.md'));
  const products = [];

  for (const file of files) {
    const filePath = path.join(CONTENT_DIR, file);
    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const { data, content } = matter(fileContent);

    if (!data.id || !data.title) continue;

    // A. Global Product Publishing: include only products with published: "yes"
    const globalPublished = parseYesNo(data.published);
    if (globalPublished !== 'yes') {
      continue;
    }

    let slug = '';
    if (data.slug) {
      slug = sanitizeSlug(String(data.slug));
      if (!slug) slug = slugify(data.title);
    } else {
      slug = slugify(data.title);
    }
    if (!slug) slug = slugify(String(data.id));

    let tab = 'normal';
    if (data.tab) {
      const rawTab = String(data.tab).trim().toLowerCase();
      tab = (rawTab === 'gadget' || rawTab === 'gadgets') ? 'gadget' : 'normal';
    }

    // C. Global and Variant Availability Calculation
    const globalAvailable = parseYesNo(data.available);
    const baseProductAvailable = globalAvailable === 'yes';

    const htmlContent = marked.parse(content || '');
    const rawTypes = Array.isArray(data.types) ? data.types : (Array.isArray(data.subProducts) ? data.subProducts : []);
    const productPrice = Number(data.price) || 0;
    const types = rawTypes
      .map((item, idx) => normalizeSubProduct(item, productPrice, globalAvailable, `${file}:types[${idx}]`))
      .filter(Boolean);

    const effectiveProductAvailable = types.length > 0
      ? Boolean(globalAvailable === 'yes' && types.some(t => t.available === true))
      : Boolean(baseProductAvailable);

    const rawImages = Array.isArray(data.images) ? data.images.map(img => String(img).trim()).filter(Boolean) : [];
    const mainImg = data.imageSrc ? String(data.imageSrc).trim() : '';
    const productImages = [];
    if (mainImg) productImages.push(mainImg);
    for (const img of rawImages) {
      if (!productImages.includes(img)) productImages.push(img);
    }
    const imageSrc = mainImg || productImages[0] || '';

    const reviews = normalizeReviews(data.reviews, file);

    let priceRange = null;
    if (data.priceRange && typeof data.priceRange === 'object' && data.priceRange.min !== undefined && data.priceRange.max !== undefined) {
      priceRange = { min: Number(data.priceRange.min) || 0, max: Number(data.priceRange.max) || 0 };
    } else {
      priceRange = computeAvailablePriceRange({ price: productPrice, types });
    }

    const tags = Array.isArray(data.tags) ? data.tags.filter(Boolean).join(', ') : (typeof data.tags === 'string' ? data.tags : '');

    // D. Preserve any additional frontmatter properties
    const extraProductProps = {};
    for (const [k, v] of Object.entries(data)) {
      if (!['id', 'slug', 'tab', 'available', 'published', 'imageSrc', 'images', 'reviews', 'title', 'description', 'price', 'priceRange', 'tags', 'types', 'subProducts'].includes(k)) {
        extraProductProps[k] = v;
      }
    }

    products.push({
      ...extraProductProps,
      id: String(data.id),
      slug,
      tab,
      available: effectiveProductAvailable,
      imageSrc,
      images: productImages,
      reviews,
      title: data.title,
      description: data.description || '',
      price: productPrice,
      priceRange,
      tags,
      types,
      content: htmlContent
    });
  }

  products.sort((a, b) => a.id.localeCompare(b.id));

  // Write data/products.json
  fs.mkdirSync(path.dirname(PRODUCTS_OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(PRODUCTS_OUTPUT_FILE, JSON.stringify(products, null, 2), 'utf-8');
  console.log(`[build-products] Compiled ${products.length} products into ${PRODUCTS_OUTPUT_FILE}`);

  // Generate data/price.json
  const priceCatalog = {};

  for (const product of products) {
    const pId = String(product.id).trim();
    const types = Array.isArray(product.types) ? product.types : [];

    if (types.length === 0) {
      const price = Number(product.price) > 0
        ? Number(product.price)
        : (Number(product.priceRange?.min) > 0 ? Number(product.priceRange.min) : 0);
      if (price > 0) {
        const key = `${normalizeId(pId)}:::_:::_`;
        priceCatalog[key] = {
          productId: pId,
          typeId: null,
          subProductId: null,
          name: product.title || 'Product',
          price
        };
      }
      continue;
    }

    for (const type of types) {
      const tId = String(type.subProductId || type.id || '').trim();
      const subProducts = Array.isArray(type.subProducts) ? type.subProducts : [];

      if (subProducts.length > 0) {
        for (const sub of subProducts) {
          const sId = String(sub.subProductId || sub.id || '').trim();
          const price = typeof sub.price === 'number' ? sub.price : (typeof type.price === 'number' ? type.price : Number(product.price));
          if (!price || isNaN(price) || price <= 0) {
            throw new Error(`[build-products] Build failed: Invalid price (${price}) for item ${pId}:::${tId}:::${sId}`);
          }
          const key = `${normalizeId(pId)}:::${normalizeId(tId)}:::${normalizeId(sId)}`;
          priceCatalog[key] = {
            productId: pId,
            typeId: tId,
            subProductId: sId,
            name: `${product.title} - ${type.subTitle || 'Type'} (${sub.subTitle || 'Option'})`,
            price
          };
        }
      } else {
        const price = typeof type.price === 'number' ? type.price : Number(product.price);
        if (!price || isNaN(price) || price <= 0) {
          throw new Error(`[build-products] Build failed: Invalid price (${price}) for item ${pId}:::${tId}:::_`);
        }
        const key = `${normalizeId(pId)}:::${normalizeId(tId)}:::_`;
        priceCatalog[key] = {
          productId: pId,
          typeId: tId,
          subProductId: null,
          name: `${product.title} - ${type.subTitle || 'Type'}`,
          price
        };
      }
    }
  }

  fs.writeFileSync(PRICE_OUTPUT_FILE, JSON.stringify(priceCatalog, null, 2), 'utf-8');
  console.log(`[build-products] Compiled ${Object.keys(priceCatalog).length} purchasable items into ${PRICE_OUTPUT_FILE}`);

  buildStandaloneProductPages(products);

  return products;
}

function buildStandaloneProductPages(products) {
  if (!fs.existsSync(HTML_OUTPUT_DIR)) fs.mkdirSync(HTML_OUTPUT_DIR, { recursive: true });
  const existingFiles = fs.readdirSync(HTML_OUTPUT_DIR).filter(file => file.endsWith('.html'));
  for (const file of existingFiles) fs.unlinkSync(path.join(HTML_OUTPUT_DIR, file));

  let count = 0;
  for (const product of products) {
    if (!product || !product.slug) continue;
    const filePath = path.join(HTML_OUTPUT_DIR, `${product.slug}.html`);
    fs.writeFileSync(filePath, generateStandaloneProductHTML(product));
    count++;
  }
  console.log(`[build-products] Generated ${count} standalone product pages in ${HTML_OUTPUT_DIR}`);
}

function buildGadgetsPage() {
  if (!fs.existsSync(INDEX_HTML_FILE)) {
    throw new Error(`[build-products] Cannot generate gadgets.html: ${INDEX_HTML_FILE} does not exist.`);
  }

  let html = fs.readFileSync(INDEX_HTML_FILE, 'utf-8');

  html = html.replace(/<title>.*?<\/title>/i, '<title>Rawgadz - Minimalist Gadgets</title>');
  html = html.replace(/<meta\s+name="description"\s+content=".*?"\s*\/?>/i, '<meta name="description" content="Explore our curated collection of minimalist gadgets and car accessories at Rawgadz.">');

  html = html.replace(/(<nav class="hidden md:flex[^>]*>[\s\S]*?<a\s+href="\/"\s+class=")[^"]*(")/i, '$1hover:text-black transition-colors font-semibold text-xs tracking-wider uppercase text-neutral-600$2');
  html = html.replace(/(<nav class="hidden md:flex[^>]*>[\s\S]*?<a\s+href="\/gadgets"\s+class=")[^"]*(")/i, '$1hover:text-black transition-colors font-bold text-xs tracking-wider uppercase text-black border-b-2 border-black pb-0.5$2');

  html = html.replace(/heroSlider\(['"]index['"]\)/g, `heroSlider('gadgets')`);
  html = html.replace(/aria-label="Hero Slider"/g, `aria-label="Gadgets Hero Slider"`);

  html = html.replace(/(?:all|resolved)\.filter\(\s*p\s*=>[^)]+\)/g, `resolved.filter(p => p.tab === 'gadget')`);
  html = html.replace(/carouselSource:\s*['"][^'"]+['"]/g, `carouselSource: '/data/gadgets.json'`);

  fs.writeFileSync(GADGETS_OUTPUT_FILE, html, 'utf-8');
  console.log(`[build-products] Generated ${GADGETS_OUTPUT_FILE}`);
}

if (require.main === module) {
  generateProductJson();
}

module.exports = {
  generateProductJson,
  buildStandaloneProductPages,
  buildGadgetsPage,
  generateStandaloneProductHTML,
  normalizeSubProduct,
  normalizeReviews,
  isValidReviewImageUrl,
  parseYesNo,
  isYes
};
