// Vercel serverless function for TanStack Start.
//
// Vercel would hand us req.body already parsed (a JS object for JSON). Passing that on
// turned it into the text "[object Object]", so every POST server action failed with "not
// valid JSON" (which is why the admin used reads only). We now forward the original bytes.
import handler from '../dist/server/server.js';

async function rawBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;

  // Vercel parses the body lazily: if nothing has read it yet, the stream is still intact.
  const chunks = [];
  for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  if (chunks.length) return Buffer.concat(chunks);

  // Already read by something else: rebuild it from what was parsed.
  const parsed = req.body;
  if (parsed == null) return undefined;
  if (Buffer.isBuffer(parsed)) return parsed;
  if (typeof parsed === 'string') return Buffer.from(parsed);
  return Buffer.from(JSON.stringify(parsed));
}

function toHeaders(nodeHeaders) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(nodeHeaders)) {
    if (value == null) continue;
    // The body may be rebuilt, so let fetch work out its length again.
    if (key === 'content-length' || key === 'transfer-encoding') continue;
    if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
    else headers.set(key, String(value));
  }
  return headers;
}

export default async function (req, res) {
  try {
    const request = new Request(new URL(req.url, `https://${req.headers.host}`), {
      method: req.method,
      headers: toHeaders(req.headers),
      body: await rawBody(req),
    });

    const response = await handler.fetch(request, {}, {});

    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      if (key !== 'set-cookie') res.setHeader(key, value);
    });
    const cookies = response.headers.getSetCookie?.() ?? [];
    if (cookies.length) res.setHeader('set-cookie', cookies);

    // Bytes, not text, so nothing gets re-encoded on the way out
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error('Server error:', error);
    res.statusCode = 500;
    res.end('Internal Server Error');
  }
}
