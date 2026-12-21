// build/build-blog.js
const fs = require('fs');
const path = require('path');
const matter = require('gray-matter');
const { marked } = require('marked');

const ROOT_DIR = process.cwd();
const CONTENT_DIR = path.join(ROOT_DIR, 'content', 'blog');
const OUTPUT_FILE = path.join(ROOT_DIR, 'data', 'blog.json');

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


// ---------------------------------------------------------------------------
// SEO / content helpers
// ---------------------------------------------------------------------------
function normalizeDate(value) {
  if (!value) return '';
  if (value instanceof Date && !isNaN(value)) return value.toISOString().slice(0, 10);
  const str = String(value).trim().replace(/-{2,}/g, '-');
  const m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const d = new Date(str);
  return isNaN(d) ? str : d.toISOString().slice(0, 10);
}

function stripMarkdown(str) {
  return String(str || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function youtubeId(url) {
  const m = String(url).match(/(?:youtube\.com\/(?:shorts\/|watch\?v=|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}

// Post-process marked HTML: embed standalone YouTube links, lazy images, scrollable tables.
function enhanceHtml(html, title) {
  let out = html;
  // A paragraph that only contains a YouTube link -> responsive embed (Shorts are vertical).
  out = out.replace(/<p>\s*<a href="([^"]+)"[^>]*>[^<]*<\/a>\s*<\/p>/g, (full, href) => {
    const id = youtubeId(href);
    if (!id) return full;
    const isShort = /\/shorts\//.test(href);
    const cls = isShort ? 'yt-embed yt-short' : 'yt-embed';
    return `<div class="${cls}"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="YouTube video" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>`;
  });
  // Images: lazy-load and make sure every image has alt text.
  out = out.replace(/<img ([^>]*?)>/g, (full, attrs) => {
    let a = attrs.replace(/\s*\/$/, '');
    if (!/\salt="[^"]+"/.test(' ' + a)) a = a.replace(/\salt=""/, '') + ` alt="${title.replace(/"/g, '&quot;')}"`;
    if (!/loading=/.test(a)) a += ' loading="lazy" decoding="async"';
    return `<img ${a}>`;
  });
  // Tables: wrap so they scroll on mobile.
  out = out.replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, '</table></div>');
  return out;
}

function generateBlogJson() {
  if (!fs.existsSync(CONTENT_DIR)) {
    fs.mkdirSync(CONTENT_DIR, { recursive: true });
  }

  const files = fs.readdirSync(CONTENT_DIR).filter(file => file.endsWith('.md'));
  const blogs = [];

  for (const file of files) {
    const filePath = path.join(CONTENT_DIR, file);
    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const { data, content } = matter(fileContent);

    if (!data.id || !data.title) continue;
    if (data.published !== undefined && /^(no|false)$/i.test(String(data.published).trim())) continue;

    let slug = '';
    if (data.slug) {
      slug = sanitizeSlug(String(data.slug));
      if (!slug) slug = slugify(data.title);
    } else {
      slug = slugify(data.title);
    }
    if (!slug) slug = slugify(String(data.id));

    const htmlContent = enhanceHtml(marked.parse(content || ''), String(data.title));
    const imageSrc = data.imageSrc || data.image || '';
    const excerpt = stripMarkdown(data.excerpt || data.summary || '');
    const date = normalizeDate(data.date);

    blogs.push({
      id: String(data.id),
      title: data.title,
      slug,
      date,
      updated: normalizeDate(data.updated) || date,
      author: data.author || 'Rawgadz',
      // Both naming styles: blog.html uses imageSrc/excerpt, post pages use image/summary.
      image: imageSrc,
      imageSrc,
      imageAlt: data.imageAlt || String(data.title),
      summary: excerpt,
      excerpt,
      seoTitle: data.seoTitle || '',
      seoDescription: data.seoDescription || '',
      cluster: String(data.cluster || 'guides').trim().toLowerCase(),
      pillar: data.pillar === true || String(data.pillar).toLowerCase() === 'yes' || String(data.pillar).toLowerCase() === 'true',
      // YouTube videos embedded on their own line (used for VideoObject schema).
      videoIds: [...new Set((content.match(/^\s*https?:\/\/\S+\s*$/gm) || []).map(l => youtubeId(l.trim())).filter(Boolean))],
      tags: Array.isArray(data.tags) ? data.tags : (typeof data.tags === 'string' ? data.tags.split(',').map(t => t.trim()).filter(Boolean) : []),
      content: htmlContent
    });
  }

  // Newest first (then highest id), so /blog and data/blog.json lead with fresh posts.
  blogs.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id.localeCompare(a.id, undefined, { numeric: true }));

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(blogs, null, 2));
  console.log(`[build-blog] Success: Compiled ${blogs.length} blog posts into ${OUTPUT_FILE}`);

  return blogs;
}

if (require.main === module) {
  generateBlogJson();
}

module.exports = generateBlogJson;
