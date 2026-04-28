import index from "./src/ui/index.html";
import { handleApiRequest } from "./src/api.ts";

const port = Number.parseInt(Bun.env.PORT ?? "3000", 10);

Bun.serve({
  port,
  routes: {
    "/": index,
    "/api/config": {
      GET: (request) => handleApiRequest(request),
    },
    "/api/mnemonic/generate": {
      POST: (request) => handleApiRequest(request),
    },
    "/api/derive": {
      POST: (request) => handleApiRequest(request),
    },
    "/api/balances": {
      GET: (request) => handleApiRequest(request),
    },
    "/api/faucet": {
      POST: (request) => handleApiRequest(request),
    },
    "/api/transfer": {
      POST: (request) => handleApiRequest(request),
    },
  },
  development: {
    hmr: true,
    console: true,
  },
});

console.log(`Solana HD Wallet UI running at http://localhost:${port}`);
