# OPTIMUS security

Three owners appear below. **Code** means this repo enforces it. **Platform** means Vercel, Neon, or Cloudflare handles it, once configured. **You** means an account setting, a decision, or an external task only you can complete.

| Control | Status | Owner and notes |
|---|---|---|
| HTTPS, TLS 1.2 or 1.3 | Platform | Vercel serves HTTPS on every domain. For a custom domain behind Cloudflare, set minimum TLS 1.2 in the dashboard (**You**). |
| Redirect HTTP to HTTPS | Platform | Vercel redirects by default. Check it after you add a domain. |
| HSTS with includeSubDomains | Code | `vercel.json`: max-age 2 years, includeSubDomains, preload. To join the preload list, submit at hstspreload.org **after** testing (**You**). |
| Encrypted DNS and DNS security | You | Enable DNSSEC on your domain and use a DNS provider that supports it. Cloudflare offers this. |
| Strong authentication, MFA on admin accounts | You | Turn on MFA for Vercel, GitHub, Neon, Google (AI Studio), and Cloudflare. The app's own sign-in is a local passcode, not cloud auth. Cloud accounts need a provider (for example Clerk or Auth.js with OAuth/WebAuthn), which is not built yet. |
| Unique passwords | You | Use a password manager. |
| Role-based permissions | You | Give the app a least-privilege Neon role, not the project owner. Give each collaborator only the access they need. |
| Content-Security-Policy | Code | `vercel.json`. Scripts only from this origin, no `eval`, no objects, `frame-ancestors 'none'`. Plugin loading is disabled automatically when the policy blocks it. |
| Subresource Integrity | Partial | All scripts are local, so SRI is not needed for them. Google Fonts CSS can't be pinned with SRI. Self-host the fonts to remove that third-party dependency (**You**, optional). |
| Input sanitization | Code | Markdown escapes HTML before formatting. Links allow only http, https, and mailto. Trusted Types is not enforced, because the app builds some DOM with innerHTML. |
| Secure cookies | Code | The app sets no cookies. If you add cookies, use Secure, HttpOnly, and SameSite=Lax. |
| Permissions-Policy, frame-ancestors, X-Frame-Options | Code | `vercel.json`: camera, microphone, geolocation, payment, and USB are off. |
| Third-party script control | Code | Scripts load only from this origin. The only third-party hosts are Google Fonts and the CloudFront welcome video, both allowed explicitly in CSP. |
| WAF, CDN, DDoS protection | Platform + You | Vercel's firewall and CDN apply. For a WAF and bot rules, put Cloudflare in front (**You**). |
| Rate limiting | Code (partial) | `/api/ai` allows 20 requests per minute per IP, per instance. For a hard limit across instances, add a shared store such as Upstash Redis (**You**). |
| Origin control on API routes | Code | API routes accept only requests from their own site by default. `ALLOWED_ORIGINS` is optional for extra domains. |
| Hidden origin IP | Platform + You | Vercel fronts the app. If you use Cloudflare, keep DNS records proxied (orange cloud). Neon is reachable only through its connection string. |
| Patching | Code | Dependabot opens update PRs weekly. CI runs `npm audit --audit-level=high` and fails on high or critical issues. |
| Secret handling | Code + You | CI blocks committed keys and database URLs. Keys live only in Vercel environment variables. Rotate any key that was ever pasted into a chat or a file. |
| Vulnerability scans, logging, alerts | Code + You | CI runs weekly. Turn on Vercel log drains or alerts (**You**). Schedule an external penetration test before storing sensitive notes (**You**). |
| Tested off-site backups | Code + You | `scripts/backup-neon.sh` makes an age-encrypted dump. `scripts/restore-test.sh` proves a restore into a scratch database. Store copies off-site and restore-test monthly (**You**). |
| Traffic and security metrics | Platform + You | Vercel Analytics and Cloudflare Analytics. Review them weekly. |
| Sign-in brute-force protection | Code (device-local) | Back-off after five wrong passcodes. This protects only the on-device passcode. Someone with access to the browser profile can clear it. |
| PCI DSS | Not applicable | OPTIMUS takes no card payments. If you add payments, use a hosted checkout (for example Stripe Checkout) so card data never reaches your server, then complete the matching PCI self-assessment. |

## Before you store anything sensitive
1. Confirm HTTPS and the security headers with https://securityheaders.com and https://observatory.mozilla.org.
2. Confirm the API rejects requests from other sites.
3. Turn on MFA on every admin account.
4. Run a backup and a restore test.
5. Read the CI audit results each week.

## Reporting a problem
Email the owner privately, do not open a public issue. Include steps to reproduce.
