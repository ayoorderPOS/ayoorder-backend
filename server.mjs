import { createServer } from "node:http";
import pg from "pg";

const { Pool } = pg;
const port = Number(process.env.PORT || 3001);
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("localhost") ? false : { rejectUnauthorized: false },
});

const initialProducts = [
  { id: 1, name: "Nasi Goreng Spesial", category: "Makanan", price: 28000, icon: "🍳", color: "#f6d6b9", stock: 18 },
  { id: 2, name: "Ayam Geprek Sambal", category: "Makanan", price: 24000, icon: "🍗", color: "#f3c9ac", stock: 12 },
  { id: 3, name: "Mie Goreng Jawa", category: "Makanan", price: 22000, icon: "🍜", color: "#f1c997", stock: 20 },
  { id: 4, name: "Beef Rice Bowl", category: "Makanan", price: 32000, icon: "🥩", color: "#dec3b2", stock: 10 },
  { id: 5, name: "Chicken Katsu", category: "Makanan", price: 29000, icon: "🍛", color: "#f2d0a8", stock: 15 },
  { id: 6, name: "French Fries", category: "Cemilan", price: 18000, icon: "🍟", color: "#f6dfa0", stock: 25 },
  { id: 7, name: "Cireng Bumbu Rujak", category: "Cemilan", price: 16000, icon: "🥟", color: "#dcc39d", stock: 22 },
  { id: 8, name: "Es Kopi Susu", category: "Minuman", price: 18000, icon: "🥤", color: "#d8c1af", stock: 30 },
  { id: 9, name: "Matcha Latte", category: "Minuman", price: 20000, icon: "🍵", color: "#bdd2a8", stock: 16 },
  { id: 10, name: "Lemon Tea", category: "Minuman", price: 15000, icon: "🍋", color: "#f5df92", stock: 28 },
  { id: 11, name: "Chocolate Milk", category: "Minuman", price: 19000, icon: "🥛", color: "#caa88c", stock: 14 },
  { id: 12, name: "Roti Bakar Coklat", category: "Cemilan", price: 17000, icon: "🍞", color: "#d6b08c", stock: 17 },
];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (response, status, payload) => {
  response.writeHead(status, {
    ...corsHeaders,
    "Content-Type": "application/json",
  });
  response.end(JSON.stringify(payload));
};

const initializeDatabase = async () => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price NUMERIC NOT NULL,
      stock INTEGER NOT NULL,
      icon TEXT NOT NULL,
      color TEXT NOT NULL
    )
  `);
  const result = await pool.query("SELECT COUNT(*)::int AS count FROM products");
  if (result.rows[0].count === 0) {
    await pool.query("BEGIN");
    try {
      for (const product of initialProducts) {
        await pool.query(
          "INSERT INTO products (id, name, category, price, stock, icon, color) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [product.id, product.name, product.category, product.price, product.stock, product.icon, product.color],
        );
      }
      await pool.query("COMMIT");
    } catch (error) {
      await pool.query("ROLLBACK");
      throw error;
    }
  }
};

const getProducts = async () => {
  const result = await pool.query(
    "SELECT id, name, category, price::float AS price, stock, icon, color FROM products ORDER BY id",
  );
  return result.rows;
};

const parseBody = (request) =>
  new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 100_000) {
        reject(new Error("Payload terlalu besar"));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("JSON tidak valid"));
      }
    });
    request.on("error", reject);
  });

const createProduct = async (input) => {
  const name = String(input.name || "").trim();
  const category = String(input.category || input.cat || "Makanan").trim();
  const price = Number(input.price);
  const stock = Number(input.stock);

  if (!name || !Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0) {
    throw new Error("Data produk tidak valid");
  }

  const styles = {
    Makanan: { icon: "🍽️", color: "#f6d6b9" },
    Minuman: { icon: "🥤", color: "#d8c1af" },
    Cemilan: { icon: "🍟", color: "#f6dfa0" },
  };
  const style = styles[category] || { icon: "🍽️", color: "#dfe8e3" };
  const result = await pool.query(
    `INSERT INTO products (id, name, category, price, stock, icon, color)
     SELECT COALESCE(MAX(id), 0) + 1, $1, $2, $3, $4, $5, $6 FROM products
     RETURNING id, name, category, price::float AS price, stock, icon, color`,
    [name, category, price, stock, input.icon || style.icon, input.color || style.color],
  );
  return result.rows[0];
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);

  if (request.method === "OPTIONS") {
    response.writeHead(204, corsHeaders);
    response.end();
    return;
  }

  try {
    if (url.pathname === "/" || url.pathname === "/health") {
      json(response, 200, { status: "ok", service: "ayoorder-api" });
      return;
    }

    if (url.pathname === "/api/products" && request.method === "GET") {
      json(response, 200, await getProducts());
      return;
    }

    if (url.pathname === "/api/products" && request.method === "POST") {
      const input = await parseBody(request);
      json(response, 201, await createProduct(input));
      return;
    }

    if (url.pathname === "/api/events" && request.method === "GET") {
      response.writeHead(200, {
        ...corsHeaders,
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });

      let previous = "";
      const send = async () => {
        try {
          const payload = JSON.stringify(await getProducts());
          if (payload !== previous) {
            response.write(`data: ${payload}\n\n`);
            previous = payload;
          }
        } catch (error) {
          console.error("SSE update failed:", error);
        }
      };

      await send();
      const timer = setInterval(send, 2000);
      request.on("close", () => clearInterval(timer));
      return;
    }

    json(response, 404, { error: "Endpoint tidak ditemukan" });
  } catch (error) {
    console.error("API error:", error);
    json(response, 500, { error: "Server gagal memproses permintaan" });
  }
});

initializeDatabase()
  .then(() => {
    server.listen(port, "0.0.0.0", () => {
      console.log(`AyoOrder API listening on port ${port}`);
    });
  })
  .catch((error) => {
    console.error("Database initialization failed:", error);
    process.exit(1);
  });
