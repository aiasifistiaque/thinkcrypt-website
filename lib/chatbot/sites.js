// Everything written on Thinkcrypt's own websites, for the chatbot: every page in each site's sitemap, read as plain
// text. Pages are fetched with Next's cache (6 hours), so a change on a site reaches the bot within hours, with
// nothing to copy by hand. Text repeated on many pages of a site (menus, footers, banners) is kept once.
// The Mint SEO app's home renders in the browser only — its story is thinkcrypt.dev/products/mint-analytics-seo.
const SITES = [
	{ name: 'Thinkcrypt website', topic: 'Thinkcrypt', base: 'https://www.thinkcrypt.dev', skip: /\/(privacy-policy|contact)$/ },
	{ name: 'Mint website (Mint, the backend + admin panel product)', topic: 'Mint', base: 'https://www.mintapp.site', skip: /\/(privacy|waitlist)$/, extra: ['/changelog'] },
	{ name: 'Commerce OS website (Instant Commerce, a ready online store)', topic: 'Commerce OS', base: 'https://commerce.tcrypt.site', skip: /\/(privacy|terms)$/ },
];

const REVALIDATE = 6 * 60 * 60;
const PER_PAGE = 6000;
const CHANGELOG = 8000;
/** The most pages a site gives the bot. */
const MAX_PAGES = 80;
const TTL = 60 * 60 * 1000;
let cached = { at: 0, text: '' };

const get = (url, as = 'text') =>
	fetch(url, { headers: { 'User-Agent': 'ThinkcryptChatbot/1.0' }, next: { revalidate: REVALIDATE } })
		.then(r => (r.ok ? r[as]() : ''))
		.catch(() => '');

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&rsquo;': '’', '&lsquo;': '‘', '&ldquo;': '“', '&rdquo;': '”', '&mdash;': '—', '&ndash;': '–', '&hellip;': '…' };

/** A page's words: headings marked, scripts, menus, header, footer and forms left out. */
export function pageText(html) {
	const title = (html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '').trim();
	let body = html.replace(/<head[\s\S]*?<\/head>/i, '');
	for (const tag of ['script', 'style', 'noscript', 'svg', 'nav', 'footer', 'header', 'template', 'iframe', 'form', 'button', 'select'])
		body = body.replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}>`, 'gi'), ' ');
	body = body
		.replace(/<h([1-4])\b[^>]*>/gi, (_, n) => `\n${'#'.repeat(Number(n))} `)
		.replace(/<li\b[^>]*>/gi, '\n- ')
		.replace(/<\/?(p|div|section|article|br|tr|td|th|h\d|li|ul|ol|main|dt|dd|blockquote|figcaption|summary|details)\b[^>]*>/gi, '\n')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&[#\w]+;/g, e => ENTITIES[e] ?? (e.startsWith('&#') ? String.fromCodePoint(parseInt(e.slice(e[2] === 'x' ? 3 : 2), e[2] === 'x' ? 16 : 10)) : ' '));
	const lines = [];
	for (let l of body.split('\n')) {
		l = l.replace(/[ \t ]+/g, ' ').trim();
		if (!l || /^[-#]+$/.test(l) || lines[lines.length - 1] === l) continue;
		lines.push(l);
	}
	return { title: title.replace(/&amp;/g, '&'), lines };
}

async function readSite(site) {
	const map = await get(`${site.base}/sitemap.xml`);
	// Read through the site's own address: a sitemap may name another domain of the same site (mintapp.shop)
	const here = u => {
		try {
			const { pathname, search } = new URL(u);
			return site.base + (pathname === '/' ? '' : pathname.replace(/\/$/, '')) + search;
		} catch {
			return '';
		}
	};
	const urls = [...new Set([...[...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => here(m[1].trim())), ...(site.extra || []).map(p => site.base + p)])]
		.filter(Boolean)
		.filter(u => !site.skip?.test(u.replace(/\/$/, '')))
		.slice(0, MAX_PAGES);
	const pages = [];
	// A few at a time: kind to the sites, quick enough for a chat
	for (let i = 0; i < urls.length; i += 8) {
		const batch = await Promise.all(urls.slice(i, i + 8).map(async url => ({ url, html: await get(url) })));
		for (const { url, html } of batch) if (html && !/<title>[^<]*404/i.test(html)) pages.push({ url, ...pageText(html) });
	}
	// Lines on 3+ pages are the site's chrome: keep the first copy only
	const seenOn = new Map();
	for (const p of pages) for (const l of new Set(p.lines)) seenOn.set(l, (seenOn.get(l) || 0) + 1);
	const kept = new Set();
	const parts = pages.map(p => {
		const lines = p.lines.filter(l => {
			if (seenOn.get(l) < 3) return true;
			if (kept.has(l)) return false;
			kept.add(l);
			return true;
		});
		const cap = /\/changelog$/.test(p.url) ? CHANGELOG : PER_PAGE;
		let text = lines.join('\n');
		if (text.length > cap) text = `${text.slice(0, cap).replace(/\n[^\n]*$/, '')}\n[…more on the page]`;
		return text ? `### Page: ${p.url}${p.title ? ` — ${p.title}` : ''}\n${text}` : '';
	});
	const body = parts.filter(Boolean).join('\n\n');
	return body ? `## ${site.topic}: everything on the ${site.name}, page by page (link people to a page when it helps)\n\n${body}` : '';
}

let reading = null;
const readAll = () =>
	(reading ??= Promise.all(SITES.map(s => readSite(s).catch(e => (console.error('chatbot site:', s.base, e?.message), '')))).then(parts => {
		const text = parts.filter(Boolean).join('\n\n');
		if (text) cached = { at: Date.now(), text };
		reading = null;
		return text || cached.text;
	}));

/**
 * All the sites' pages as one text; kept an hour per server (each page fetch is cached 6 hours). A chat waits at
 * most `waitMs` for a fresh read — the first one after a deploy reads every page — and otherwise goes on with what
 * it had, while the read finishes for the next message.
 */
export async function getSitesText({ waitMs = 9000 } = {}) {
	if (cached.text && Date.now() - cached.at < TTL) return cached.text;
	const read = readAll();
	if (cached.text) return cached.text;
	return Promise.race([read, new Promise(r => setTimeout(() => r(''), waitMs))]);
}
