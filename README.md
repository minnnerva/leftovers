# West Cambridge Leftover Food

A simple board where anyone on the West Cambridge site can post leftover food from seminars and events, so it gets eaten instead of thrown away.

- No sign-up needed
- Posts disappear automatically when their time runs out, or when someone taps "All gone"
- Runs free on Cloudflare Workers. Posts are stored in a Durable Object, which Cloudflare creates automatically, so there's nothing extra to set up.

## Files
- `public/index.html`: the website
- `src/index.js`: the small server that stores and serves posts
- `wrangler.jsonc`: Cloudflare settings

## Deploy
1. Upload these files to a new GitHub repository, keeping the `public` and `src` folders.
2. In Cloudflare, go to **Workers & Pages → Create → Import a repository** and pick the repo. Keep the default deploy command (`npx wrangler deploy`).
3. In the project's **Domains** tab, enable the workers.dev URL or add a custom domain.

## Change the list of buildings
Edit the `BUILDINGS` list at the top of `src/index.js`.
