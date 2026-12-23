# Vercel deployment

## Project settings

- Framework preset: Vite
- Build command: `npm run build`
- Output directory: `dist`
- Node.js: 22.x (22.12 or newer)

The API is served by one Node.js Function in `api/index.ts`. Vercel rewrites API requests and the Spotify OAuth callback to that function, which restores the original request path before Tinyhttp dispatches the existing routes. Express is not used. Vercel serves the Vite build as static files and rewrites client-side routes to `index.html`.

## Environment variables

Add these in Vercel → Project → Settings → Environment Variables:

- `APP_URL`: the canonical public site URL, for example `https://your-project.vercel.app`
- `SESSION_SECRET`: a long random secret (at least 32 characters). Generate one with `openssl rand -hex 32`. Keep it private and stable across deployments.
- `SPOTIFY_CLIENT_ID`
- `SPOTIFY_CLIENT_SECRET`
- `SPOTIFY_REDIRECT_URI`: exactly `https://your-project.vercel.app/auth/callback`
- `GEMINI_API_KEY` (if voice interpretation is enabled)
- `ELEVENLABS_API_KEY` and `ELEVENLABS_VOICE_ID` (if voice features are enabled)

Register the exact `SPOTIFY_REDIRECT_URI` in the Spotify Developer Dashboard. Set `APP_URL` to the same canonical origin. Do not change `SESSION_SECRET` after users have connected Spotify, or existing encrypted sessions will become invalid.

## Stateless sessions

OAuth state is validated with an HMAC and Spotify access/refresh tokens are encrypted into an HttpOnly, Secure cookie using AES-256-GCM. No in-memory session map or external database is required. Refreshed tokens are written back to the encrypted cookie.

## Verification

GitHub Actions runs `npm install`, `npm run lint`, and `npm run build` on pushes and pull requests to `main`. Wait for the CI workflow to pass before deploying. The repository does not currently commit a package lockfile, so dependency installation is performed with `npm install`.
