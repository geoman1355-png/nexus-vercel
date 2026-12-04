// Vercel serverless function: restricted HTML viewer proxy.
// Configure PROXY_ALLOWED_HOSTS as a comma-separated allowlist, e.g.
// example.com,developer.mozilla.org

const MAX_HTML_BYTES = 2 * 1024 * 1024;

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).send('Method not allowed');
  }

  let target;
  try {
    target = new URL(String(req.query.url || ''));
  } catch {
    return res.status(400).send('Invalid URL');
  }

  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
    return res.status(400).send('Only public HTTP and HTTPS URLs are supported.');
  }

  const allowed = (process.env.PROXY_ALLOWED_HOSTS || '')
    .split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  const host = target.hostname.toLowerCase();
  const hostAllowed = allowed.some(domain => host === domain || host.endsWith('.' + domain));
  if (!hostAllowed) {
    return res.status(403).send('This domain is not on the proxy allowlist. Add its hostname to PROXY_ALLOWED_HOSTS in Vercel project settings.');
  }

  try {
    const upstream = await fetch(target.href, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': 'NexusViewer/1.0', 'Accept': 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(8000)
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      return res.status(502).send('The destination redirected. Open it in a new tab or use its final URL.');
    }
    if (!upstream.ok) return res.status(upstream.status).send('The destination returned HTTP ' + upstream.status);

    const type = upstream.headers.get('content-type') || '';
    if (!type.includes('text/html') && !type.includes('application/xhtml+xml')) {
      return res.status(415).send('This viewer currently supports HTML pages only.');
    }

    const declaredLength = Number(upstream.headers.get('content-length') || 0);
    if (declaredLength > MAX_HTML_BYTES) return res.status(413).send('Page is too large for the viewer.');
    const html = await upstream.text();
    if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) return res.status(413).send('Page is too large for the viewer.');

    // Resolve relative assets against the original page. This does not rewrite every
    // site API or script, so complex sites may still require their official embed.
    const base = '<base href="' + target.origin + target.pathname.replace(/[^/]*$/, '') + '">';
    let output = html;
    if (/<head[^>]*>/i.test(output)) output = output.replace(/<head([^>]*)>/i, '<head$1>' + base);
    else output = '<!doctype html><html><head>' + base + '</head><body>' + output + '</body></html>';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Do not forward upstream frame restrictions; the browser still enforces other
    // site security rules and this viewer is not a universal compatibility layer.
    return res.status(200).send(output);
  } catch (error) {
    return res.status(502).send('Could not load this page: ' + (error.name === 'TimeoutError' ? 'request timed out' : 'upstream request failed'));
  }
};
