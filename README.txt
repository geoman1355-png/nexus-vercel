NEXUS — VERCEL DEPLOYMENT

Files:
- index.html       Your Nexus site
- api/proxy.js     Restricted Vercel HTML viewer endpoint
- vercel.json      Vercel function configuration

DEPLOY
1. Upload these files to a GitHub repository (keep api/proxy.js in the api folder).
2. Import that repository in Vercel.
3. In Vercel: Project Settings > Environment Variables, add:
   Name: PROXY_ALLOWED_HOSTS
   Value: example.com,developer.mozilla.org
   Replace these with the domains you actually want to permit. Use hostnames only,
   separated by commas; do not include https:// or paths.
4. Redeploy after setting the environment variable.

IMPORTANT LIMITATIONS
- This is a restricted HTML viewer, not a universal anonymous proxy or VPN.
- Only domains listed in PROXY_ALLOWED_HOSTS are accepted.
- It supports HTML pages only. Complex websites may break because their APIs,
  scripts, cookies, redirects, and media are not all routed through the backend.
- YouTube's homepage is not designed to be embedded this way. For videos, use
  YouTube's official embed URL/player or the Open in new tab button.
- Do not turn this into an unrestricted public proxy; that can create security,
  abuse, and hosting-cost problems.
