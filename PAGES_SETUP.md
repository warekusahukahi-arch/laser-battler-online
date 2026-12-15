# GitHub Pages setup

The Pages workflow publishes the static client from `public/`. The online game server still runs on Cloudflare Workers and Durable Objects.

1. Create a public GitHub repository named `laser-battler-online` and push this project to its `main` branch.
2. Deploy the Worker with `npm run deploy`. Use the deployed `https://…workers.dev` URL as the game server origin.
3. In the repository, open **Settings → Secrets and variables → Actions → Variables**, then add `GAME_API_ORIGIN` with that Worker URL.
4. In **Settings → Pages**, select **GitHub Actions** as the build and deployment source.
5. Push to `main` or run **Deploy static site to GitHub Pages** from the Actions tab.

The workflow sets `public/config.js` during deployment so the Pages client calls the Worker for room listing and WebSocket play. Keep `GAME_API_ORIGIN` as a repository variable; it is a public URL, not a secret.
