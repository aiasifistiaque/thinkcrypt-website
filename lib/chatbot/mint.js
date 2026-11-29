// The Mint panel's own chatbot (Thinkcrypt Website project → Chatbot page: AI, key, behaviour, knowledge).
// When it is on there (Mint turned it on for the project and "Live" is ticked), the site passes messages to it with
// the server key; replies and chats are then made and saved by Mint. Mint docs: backend/docs/chatbot (D8).
const API = process.env.MINT_API;
const KEY = process.env.MINT_API_KEY;
const SERVER_KEY = process.env.MINT_SERVER_KEY;

let cached = { on: false, at: 0 };

// Asked at most once a minute; false when Mint can't be reached (the site's own bot answers then)
export async function mintChatOn() {
	if (!API || !KEY || !SERVER_KEY) return false;
	if (Date.now() - cached.at < 60 * 1000) return cached.on;
	let on = false;
	try {
		const res = await fetch(`${API}/chatbot?apiKey=${KEY}`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
		on = res.ok && Boolean((await res.json())?.on);
	} catch {}
	cached = { on, at: Date.now() };
	return on;
}

async function post(path, body) {
	const res = await fetch(`${API}${path}?apiKey=${KEY}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', 'X-Api-Key': SERVER_KEY },
		body: JSON.stringify(body),
		cache: 'no-store',
		signal: AbortSignal.timeout(28000),
	});
	const out = await res.json().catch(() => null);
	if (!res.ok) throw new Error(`Mint ${path}: ${res.status} ${out?.message || ''}`.trim());
	return out;
}

export const mintChat = async ({ channel, externalId, text, name, page }) =>
	String((await post('/chatbot/chat', { channel, visitorId: externalId, message: text, ...(name && { name }), ...(page && { page }) }))?.reply || '');

export const mintStaff = ({ channel, externalId, text }) => post('/chatbot/staff', { channel, visitorId: externalId, message: text });
