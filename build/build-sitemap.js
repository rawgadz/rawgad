// build/build-sitemap.js
const fs = require('fs');
const path = require('path');

const ROOT_DIR = process.cwd();
// Canonical host is www (rawgadz.com redirects to www). Normalize even if SITE_URL env lacks www.
const BASE_URL = (process.env.SITE_URL || 'https://www.rawgadz.com').replace(/\/+$/, '').replace(/^https?:\/\/rawgadz\.com$/i, 'https://www.rawgadz.com');
const OUTPUT_FILE = path.join(ROOT_DIR, 'sitemap.xml');

const IGNORED_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  '.github',
  '.gemini',
  'scratch',
  'api',
  'build',
  'data',
  'js',
  'image',
  'content'
]);

const EXCLUDED_PAGE_STEMS = new Set([
  'admin',
  'order',
  'orders',
  'inventory',
  'login',
  'checkout',
  'checkout02',
  'thank',
  'fail',
  'test'
]);

function shouldExcludeFile(relativePath) {
  const normalizedRel = relativePath.split(path.sep).join('/');
  const pathParts = normalizedRel.split('/');
  const filename = pathParts[pathParts.length - 1];
  const stem = filename.replace(/\.html$/i, '').toLowerCase();

  if (!filename.toLowerCase().endsWith('.html')) {
    return true;
  }

  for (let i = 0; i < pathParts.length - 1; i++) {
    const segment = pathParts[i].toLowerCase();
    if (EXCLUDED_PAGE_STEMS.has(segment)) return true;
  }

  if (EXCLUDED_PAGE_STEMS.has(stem)) return true;
  return false;
}

function scanDirectory(dir, rootDir, results = []) {
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(rootDir, fullPath);

    if (entry.isDirectory()) {
      if (IGNORED_DIRECTORIES.has(entry.name)) continue;
      scanDirectory(fullPath, rootDir, results);
    } else if (entry.isFile()) {
      if (!shouldExcludeFile(relativePath)) {
        const stats = fs.statSync(fullPath);
        results.push({
          relativePath: relativePath.split(path.sep).join('/'),
          lastModified: stats.mtime
        });
      }
    }
  }

  return results;
}

// Real "last changed" dates from the content files. Google only trusts lastmod when it is
// accurate, and file mtimes on Vercel are all the build time, so pages without a known
// content date get no lastmod at all.
function contentDates() {
  const dates = new Map();
  const matter = (() => { try { return require('gray-matter'); } catch (e) { return null; } })();
  const blogJson = path.join(ROOT_DIR, 'data', 'blog.json');
  if (fs.existsSync(blogJson)) {
    for (const b of JSON.parse(fs.readFileSync(blogJson, 'utf-8'))) {
      if (b.slug) dates.set(`blog/${b.slug}`, b.updated || b.date);
    }
  }
  const productDir = path.join(ROOT_DIR, 'content', 'product');
  const productsJson = path.join(ROOT_DIR, 'data', 'products.json');
  if (fs.existsSync(productsJson) && fs.existsSync(productDir) && matter) {
    const byId = new Map(JSON.parse(fs.readFileSync(productsJson, 'utf-8')).map(p => [String(p.id), p.slug]));
    for (const file of fs.readdirSync(productDir).filter(f => f.endsWith('.md'))) {
      try {
        const { data } = matter(fs.readFileSync(path.join(productDir, file), 'utf-8'));
        const slug = byId.get(String(data.id));
        const fileDate = (file.match(/^(\d{4}-\d{2}-\d{2})/) || [])[1];
        const raw = data.updated || fileDate;
        const date = raw instanceof Date ? raw.toISOString().slice(0, 10) : (raw ? String(raw).slice(0, 10) : '');
        if (slug && /^\d{4}-\d{2}-\d{2}$/.test(date)) dates.set(`product/${String(slug).replace(/\/+$/, '')}`, date);
      } catch (e) { /* skip unreadable product */ }
    }
  }
  // The blog index changes whenever a post is added or updated.
  const newestBlog = [...dates.entries()].filter(([k]) => k.startsWith('blog/')).map(([, v]) => v).sort().pop();
  if (newestBlog) dates.set('blog', newestBlog);
  return dates;
}

function generateSitemapXml(entries) {
  const dates = contentDates();
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
  ];

  for (const entry of entries) {
    const cleanPath = entry.relativePath.replace(/\.html$/i, '');
    const loc = cleanPath === 'index' ? `${BASE_URL}/` : `${BASE_URL}/${cleanPath}`;
    const lastmod = dates.get(cleanPath);

    lines.push('  <url>');
    lines.push(`    <loc>${loc}</loc>`);
    if (lastmod) lines.push(`    <lastmod>${lastmod}</lastmod>`);
    lines.push('  </url>');
  }

  lines.push('</urlset>');
  return lines.join('\n');
}

function buildSitemap() {
  const pages = scanDirectory(ROOT_DIR, ROOT_DIR);
  const xml = generateSitemapXml(pages);
  fs.writeFileSync(OUTPUT_FILE, xml, 'utf8');
  console.log(`[build-sitemap] Success: Indexed ${pages.length} public pages into ${OUTPUT_FILE}`);
}

if (require.main === module) {
  buildSitemap();
}

module.exports = buildSitemap;
