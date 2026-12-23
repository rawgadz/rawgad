// build/build-html-blog.js
const fs = require('fs');
const path = require('path');

const ROOT_DIR = process.cwd();
const BLOG_FILE = path.join(ROOT_DIR, 'data', 'blog.json');
const OUTPUT_DIR = path.join(ROOT_DIR, 'blog');

function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

const SITE_URL = 'https://www.rawgadz.com';
const CLUSTERS = require('./blog-clusters');
const CLUSTER_MAP = new Map(CLUSTERS.map(c => [c.key, c]));
const VIDEO_FILE = path.join(__dirname, 'youtube-videos.json');
const VIDEOS = fs.existsSync(VIDEO_FILE) ? JSON.parse(fs.readFileSync(VIDEO_FILE, 'utf-8')) : {};
const BLOG_INDEX_FILE = path.join(ROOT_DIR, 'blog.html');

function clusterOf(blog) {
  return CLUSTER_MAP.get(blog.cluster) || CLUSTER_MAP.get('guides');
}

function formatDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (isNaN(d)) return iso || '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

// Video schema for YouTube videos embedded in the post (only when we know the metadata).
function videoObjects(blog) {
  return (blog.videoIds || []).filter(id => VIDEOS[id]).map(id => {
    const v = VIDEOS[id];
    return {
      '@type': 'VideoObject',
      name: v.name,
      description: v.description,
      thumbnailUrl: [`https://i.ytimg.com/vi/${id}/hqdefault.jpg`],
      uploadDate: v.uploadDate,
      duration: v.duration,
      contentUrl: `https://www.youtube.com/watch?v=${id}`,
      embedUrl: `https://www.youtube.com/embed/${id}`,
      publisher: { '@type': 'Organization', name: 'Rawgadz', url: `${SITE_URL}/` }
    };
  });
}

// Pillar first, then the newest siblings in the same cluster; topped up with the latest posts.
function relatedPosts(blog, allBlogs, max = 6) {
  const others = allBlogs.filter(b => b.slug !== blog.slug);
  const same = others.filter(b => b.cluster === blog.cluster)
    .sort((a, b) => (b.pillar - a.pillar) || (b.date || '').localeCompare(a.date || ''));
  const picked = same.slice(0, max);
  for (const b of others) {
    if (picked.length >= max) break;
    if (!picked.includes(b)) picked.push(b);
  }
  return { same: picked.filter(b => b.cluster === blog.cluster), more: picked.filter(b => b.cluster !== blog.cluster) };
}

function postCard(b, compact) {
  const cl = clusterOf(b);
  return `<a href="/blog/${escapeHtml(b.slug)}" class="group block bg-white border border-neutral-200 rounded-2xl overflow-hidden hover:border-neutral-400 hover:shadow-sm transition-all">
          ${b.image ? `<div class="aspect-video bg-neutral-100 overflow-hidden"><img src="${escapeHtml(b.image)}" alt="${escapeHtml(b.imageAlt || b.title)}" width="1200" height="675" loading="lazy" decoding="async" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"></div>` : ''}
          <div class="p-5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-neutral-500">${b.pillar ? 'Main guide · ' : ''}${escapeHtml(cl.name)}</span>
            <h3 class="mt-1 font-bold text-neutral-900 leading-snug">${escapeHtml(b.title)}</h3>
            ${!compact && b.excerpt ? `<p class="mt-2 text-sm text-neutral-600 leading-relaxed">${escapeHtml(truncateAtWord(b.excerpt, 150))}</p>` : ''}
            <span class="mt-3 inline-block text-xs font-bold uppercase tracking-wider text-neutral-900">Read guide &rarr;</span>
          </div>
        </a>`;
}

function relatedHtml(blog, allBlogs) {
  const { same, more } = relatedPosts(blog, allBlogs);
  const cl = clusterOf(blog);
  const section = (title, list) => list.length ? `
    <section class="mb-12" aria-label="${escapeHtml(title)}">
      <h2 class="text-xl md:text-2xl font-black tracking-tight mb-6">${escapeHtml(title)}</h2>
      <div class="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        ${list.map(b => postCard(b, true)).join('\n        ')}
      </div>
    </section>` : '';
  return `${section(`More in ${cl.name}`, same)}${section('Latest guides', more)}
    <section class="mb-16 bg-neutral-900 text-white rounded-2xl p-6 md:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
      <div>
        <p class="text-lg font-black">Shop at Rawgadz</p>
        <p class="text-sm text-neutral-300">Cash on Delivery all over Bangladesh. Check the product before you pay.</p>
      </div>
      <div class="flex flex-wrap gap-3">
        <a href="${escapeHtml(cl.shop.href)}" class="bg-white text-black text-xs font-black uppercase tracking-wider px-4 py-3 rounded-xl">${escapeHtml(cl.shop.label)}</a>
        <a href="/blog" class="border border-white/40 text-white text-xs font-black uppercase tracking-wider px-4 py-3 rounded-xl">All guides</a>
      </div>
    </section>`;
}


function truncateAtWord(str, max) {
  str = String(str || '').replace(/\s+/g, ' ').trim();
  if (str.length <= max) return str;
  const cut = str.slice(0, max + 1);
  const i = cut.lastIndexOf(' ');
  return cut.slice(0, i > max * 0.6 ? i : max).replace(/[\s,–\-|:;(&]+$/, '');
}

function titleCase(str) {
  return String(str || '').replace(/\b\w/g, c => c.toUpperCase());
}

function blogSeoTitle(blog) {
  if (blog.seoTitle) return String(blog.seoTitle).trim();
  const suffix = ' | Rawgadz';
  return truncateAtWord(blog.title, 60 - suffix.length) + suffix;
}

function blogSeoDescription(blog) {
  if (blog.seoDescription) return String(blog.seoDescription).trim();
  return truncateAtWord(blog.summary || blog.title, 158);
}

function blogJsonLd(blog, canonicalUrl, description) {
  const graph = [
    {
      '@type': 'BlogPosting',
      '@id': `${canonicalUrl}#article`,
      headline: String(blog.title).slice(0, 110),
      description,
      image: blog.image ? [blog.image] : undefined,
      datePublished: blog.date || undefined,
      dateModified: blog.updated || blog.date || undefined,
      author: { '@type': 'Person', name: titleCase(blog.author) },
      publisher: {
        '@type': 'Organization',
        name: 'Rawgadz',
        url: `${SITE_URL}/`,
        logo: { '@type': 'ImageObject', url: `${SITE_URL}/content/images/favicon.png` }
      },
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
      inLanguage: 'en',
      articleSection: clusterOf(blog).name
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog` },
        { '@type': 'ListItem', position: 3, name: String(blog.title), item: canonicalUrl }
      ]
    }
  ];
  const videos = videoObjects(blog);
  if (videos.length) {
    graph[0].video = videos;
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

function generateHTML(blog, allBlogs) {
  const cl = clusterOf(blog);
  const canonicalUrl = `${SITE_URL}/blog/${blog.slug}`;
  const seoTitle = blogSeoTitle(blog);
  const seoDescription = blogSeoDescription(blog);
  const jsonLd = blogJsonLd(blog, canonicalUrl, seoDescription);
  const tagsHtml = Array.isArray(blog.tags)
    ? blog.tags.map(tag => `<span class="bg-neutral-100 text-neutral-800 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider border border-neutral-200">${escapeHtml(tag)}</span>`).join('\n             ')
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(seoTitle)}</title>
  <meta name="description" content="${escapeHtml(seoDescription)}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:site_name" content="Rawgadz">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${escapeHtml(seoTitle)}">
  <meta property="og:description" content="${escapeHtml(seoDescription)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${escapeHtml(blog.image || '')}">
  <meta property="article:published_time" content="${escapeHtml(blog.date || '')}">
  <meta property="article:modified_time" content="${escapeHtml(blog.updated || blog.date || '')}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(seoTitle)}">
  <meta name="twitter:description" content="${escapeHtml(seoDescription)}">
  <meta name="twitter:image" content="${escapeHtml(blog.image || '')}">
  <script type="application/ld+json">${jsonLd}</script>
  
  <script src="https://cdn.tailwindcss.com"></script>
  <script defer src="https://cdn.jsdelivr.net/npm/alpinejs@3.x.x/dist/cdn.min.js"></script>
  <script src="/js/stock.js"></script>
  <script src="/js/meta-pixel.js"></script>
  <script src="/js/favicon.js" defer></script>
  <script src="/js/search.js" defer></script>
  <style>
    [x-cloak] { display: none !important; }
    .no-scrollbar::-webkit-scrollbar { display: none; }
    .prose p { margin-bottom: 1.25rem; line-height: 1.75; }
    .prose h2 { font-size: 1.5rem; font-weight: 800; margin-top: 2rem; margin-bottom: 1rem; color: #171717; }
    .prose h3 { font-size: 1.25rem; font-weight: 700; margin-top: 1.5rem; margin-bottom: 0.75rem; color: #262626; }
    .prose ul { list-style-type: disc; padding-left: 1.5rem; margin-bottom: 1.25rem; }
    .prose li { margin-bottom: 0.5rem; }
    .prose img { border-radius: 0.75rem; margin-top: 1.5rem; margin-bottom: 1.5rem; width: 100%; object-fit: cover; }
    .prose a { color: #000; text-decoration: underline; font-weight: 600; }
    .prose ol { list-style-type: decimal; padding-left: 1.5rem; margin-bottom: 1.25rem; }
    .prose hr { margin: 2rem 0; border-color: #e5e5e5; }
    .prose img { max-height: 520px; object-fit: contain; background: #f5f5f5; }
    .prose .table-wrap { overflow-x: auto; margin: 1.5rem 0; }
    .prose table { width: 100%; border-collapse: collapse; font-size: 0.95rem; }
    .prose th, .prose td { border: 1px solid #e5e5e5; padding: 0.6rem 0.75rem; text-align: left; vertical-align: top; }
    .prose th { background: #171717; color: #fff; font-weight: 700; }
    .prose tr:nth-child(even) td { background: #fafafa; }
    .prose .yt-embed { position: relative; width: 100%; aspect-ratio: 16 / 9; margin: 1.5rem auto; border-radius: 0.75rem; overflow: hidden; background: #000; }
    .prose .yt-embed.yt-short { max-width: 340px; aspect-ratio: 9 / 16; }
    .prose .yt-embed iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
    .prose blockquote { border-left: 4px solid #171717; padding: 0.75rem 1rem; background: #fafafa; margin: 1.5rem 0; border-radius: 0 0.5rem 0.5rem 0; }
  </style>
</head>
<body class="bg-[#FBFBFB] text-neutral-900 font-sans antialiased selection:bg-black selection:text-white pb-20">

  <!-- Sticky Navbar -->
  <header class="sticky top-0 z-40 bg-white/80 backdrop-blur-md border-b border-neutral-200">
    <div class="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
      <a href="/blog" class="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-neutral-500 hover:text-black transition-colors">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
        Back to Blog
      </a>
      <a href="/" class="font-black text-lg tracking-wider text-black uppercase hover:opacity-80 transition-opacity">Rawgadz</a>
      <nav class="flex items-center gap-4 text-xs font-bold uppercase tracking-wider text-neutral-500">
        <div data-rg-search="compact" class="flex items-center"></div>
        <a href="/car-steering-cover" class="hidden sm:inline hover:text-black">Steering Covers</a>
        <a href="/car_accessories" class="hover:text-black">Shop</a>
      </nav>
    </div>
  </header>

  <main class="max-w-4xl mx-auto px-4 pt-10">
    <nav aria-label="Breadcrumb" class="mb-5 text-xs font-medium text-neutral-500">
      <ol class="flex flex-wrap items-center gap-1.5">
        <li><a href="/" class="hover:text-black">Home</a></li><li aria-hidden="true">›</li>
        <li><a href="/blog" class="hover:text-black">Blog</a></li><li aria-hidden="true">›</li>
        <li><a href="/blog#${escapeHtml(cl.key)}" class="hover:text-black">${escapeHtml(cl.name)}</a></li>
      </ol>
    </nav>
    <div class="mb-8">
      <div class="flex flex-wrap gap-2 mb-4">
        ${tagsHtml}
      </div>
      <h1 class="text-3xl md:text-5xl font-black tracking-tight text-neutral-900 leading-tight mb-4">${escapeHtml(blog.title)}</h1>
      <div class="flex items-center gap-4 text-xs font-medium text-neutral-500">
        <span>By ${escapeHtml(titleCase(blog.author))}</span>
        <span>•</span>
        <time datetime="${escapeHtml(blog.date)}">${escapeHtml(formatDate(blog.date))}</time>
        ${blog.updated && blog.updated !== blog.date ? `<span>•</span><span>Updated <time datetime="${escapeHtml(blog.updated)}">${escapeHtml(formatDate(blog.updated))}</time></span>` : ''}
      </div>
    </div>

    ${blog.image ? `<div class="mb-10 rounded-2xl overflow-hidden border border-neutral-200 shadow-sm aspect-video max-h-[450px]"><img src="${escapeHtml(blog.image)}" alt="${escapeHtml(blog.imageAlt || blog.title)}" width="1200" height="675" fetchpriority="high" class="w-full h-full object-cover"></div>` : ''}

    <article class="prose max-w-none text-neutral-800 text-base md:text-lg leading-relaxed mb-16 bg-white p-6 md:p-10 rounded-2xl border border-neutral-200 shadow-sm">
      ${blog.content}
    </article>
    ${relatedHtml(blog, allBlogs)}
  </main>
</body>
</html>`;
}

// Server-render the post list into blog.html (between the BLOG-LIST markers), grouped by
// topical cluster with the pillar guide first, so Google sees every post link in the HTML.
function buildBlogIndex(blogs) {
  if (!fs.existsSync(BLOG_INDEX_FILE)) return;
  let html = fs.readFileSync(BLOG_INDEX_FILE, 'utf-8');
  const start = '<!-- BLOG-LIST:START -->';
  const end = '<!-- BLOG-LIST:END -->';
  const a = html.indexOf(start), b = html.indexOf(end);
  if (a < 0 || b < a) { console.warn('[build-html-blog] blog.html has no BLOG-LIST markers; skipped'); return; }

  const latest = blogs.slice(0, 3);
  const sections = CLUSTERS.map(cl => {
    const posts = blogs.filter(p => clusterOf(p).key === cl.key)
      .sort((x, y) => (y.pillar - x.pillar) || (y.date || '').localeCompare(x.date || ''));
    if (!posts.length) return '';
    return `
      <section id="${escapeHtml(cl.key)}" class="w-full scroll-mt-24">
        <div class="border-b border-neutral-200 pb-4 mb-6 flex flex-col md:flex-row md:items-end md:justify-between gap-2">
          <div>
            <h2 class="text-xl md:text-2xl font-black tracking-tight text-black">${escapeHtml(cl.name)}</h2>
            <p class="text-sm text-neutral-500 mt-1">${escapeHtml(cl.intro)}</p>
          </div>
          <a href="${escapeHtml(cl.shop.href)}" class="text-xs font-black uppercase tracking-wider text-black whitespace-nowrap">${escapeHtml(cl.shop.label)} &rarr;</a>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        ${posts.map(p => postCard(p, false)).join('\n        ')}
        </div>
      </section>`;
  }).join('\n');

  const nav = CLUSTERS.filter(cl => blogs.some(p => clusterOf(p).key === cl.key))
    .map(cl => `<a href="#${escapeHtml(cl.key)}" class="bg-white border border-neutral-200 rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wider hover:border-black">${escapeHtml(cl.name)}</a>`).join('\n        ');

  const list = `${start}
      <section class="w-full" aria-label="Latest guides">
        <h2 class="text-xl md:text-2xl font-black tracking-tight text-black mb-6">Latest guides</h2>
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        ${latest.map(p => postCard(p, false)).join('\n        ')}
        </div>
      </section>
      <nav aria-label="Blog topics" class="w-full flex flex-wrap gap-2">
        ${nav}
      </nav>
${sections}
      ${end}`;
  html = html.slice(0, a) + list + html.slice(b + end.length);

  const itemList = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Rawgadz Car Guides',
    url: `${SITE_URL}/blog`,
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: blogs.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE_URL}/blog/${p.slug}`, name: String(p.title) }))
    }
  };
  html = html.replace(/<script type="application\/ld\+json" id="blog-itemlist">[\s\S]*?<\/script>/,
    `<script type="application/ld+json" id="blog-itemlist">${JSON.stringify(itemList).replace(/</g, '\\u003c')}</script>`);
  fs.writeFileSync(BLOG_INDEX_FILE, html, 'utf-8');
  console.log(`[build-html-blog] Rendered ${blogs.length} posts into blog.html`);
}

function buildHtmlBlog() {
  if (!fs.existsSync(BLOG_FILE)) {
    const generateBlogJson = require('./build-blog');
    generateBlogJson();
  }

  const blogs = JSON.parse(fs.readFileSync(BLOG_FILE, 'utf-8'));
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  for (const blog of blogs) {
    const outPath = path.join(OUTPUT_DIR, `${blog.slug}.html`);
    fs.writeFileSync(outPath, generateHTML(blog, blogs), 'utf-8');
  }
  buildBlogIndex(blogs);

  console.log(`[build-html-blog] Success: Generated ${blogs.length} HTML pages in ${OUTPUT_DIR}`);
}

if (require.main === module) {
  buildHtmlBlog();
}

module.exports = buildHtmlBlog;
