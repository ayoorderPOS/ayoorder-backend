# AyoOrder Public API

Backend publik terpisah untuk produk AyoOrder, berjalan di Cloudflare Workers dengan D1 Database.

## Endpoint

- `GET /health`
- `GET /api/products`
- `POST /api/products`
- `GET /api/events` (Server-Sent Events)

## Deployment

```powershell
npm install
npx wrangler login
npx wrangler d1 create ayoorder-db
npx wrangler deploy
```

URL produksi:

```text
https://ayoorder-api.ayoorder02.workers.dev
```
