# AyoOrder Public API

Backend publik terpisah untuk produk AyoOrder.

## Endpoint

- `GET /health`
- `GET /api/products`
- `POST /api/products`
- `GET /api/events` (Server-Sent Events)

Produk disimpan melalui Deno KV sehingga tetap tersedia setelah deployment restart.
