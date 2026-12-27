const initialProducts = [
  [1, "Nasi Goreng Spesial", "Makanan", 28000, 18, "🍳", "#f6d6b9"],
  [2, "Ayam Geprek Sambal", "Makanan", 24000, 12, "🍗", "#f3c9ac"],
  [3, "Mie Goreng Jawa", "Makanan", 22000, 20, "🍜", "#f1c997"],
  [4, "Beef Rice Bowl", "Makanan", 32000, 10, "🥩", "#dec3b2"],
  [5, "Chicken Katsu", "Makanan", 29000, 15, "🍛", "#f2d0a8"],
  [6, "French Fries", "Cemilan", 18000, 25, "🍟", "#f6dfa0"],
  [7, "Cireng Bumbu Rujak", "Cemilan", 16000, 22, "🥟", "#dcc39d"],
  [8, "Es Kopi Susu", "Minuman", 18000, 30, "🥤", "#d8c1af"],
  [9, "Matcha Latte", "Minuman", 20000, 16, "🍵", "#bdd2a8"],
  [10, "Lemon Tea", "Minuman", 15000, 28, "🍋", "#f5df92"],
  [11, "Chocolate Milk", "Minuman", 19000, 14, "🥛", "#caa88c"],
  [12, "Roti Bakar Coklat", "Cemilan", 17000, 17, "🍞", "#d6b08c"],
];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const categoryStyle = (category) => {
  const styles = {
    Makanan: { icon: "🍽️", color: "#f6d6b9" },
    Minuman: { icon: "🥤", color: "#d8c1af" },
    Cemilan: { icon: "🍟", color: "#f6dfa0" },
  };
  return styles[category] || { icon: "🍽️", color: "#dfe8e3" };
};

const initializeProducts = async (db) => {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price REAL NOT NULL,
      stock INTEGER NOT NULL,
      icon TEXT NOT NULL,
      color TEXT NOT NULL
    )
  `).run();
  const count = await db.prepare("SELECT COUNT(*) AS count FROM products").first("count");
  if (Number(count) > 0) return;

  const statements = initialProducts.map((product) =>
    db.prepare(
      "INSERT OR IGNORE INTO products (id, name, category, price, stock, icon, color) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(...product),
  );
  await db.batch(statements);
};

const getProducts = async (db) => {
  await initializeProducts(db);
  const result = await db.prepare(
    "SELECT id, name, category, price, stock, icon, color FROM products ORDER BY id",
  ).all();
  return result.results;
};

const createProduct = async (db, input) => {
  const name = String(input.name || "").trim();
  const category = String(input.category || input.cat || "Makanan").trim();
  const price = Number(input.price);
  const stock = Number(input.stock);

  if (!name || !Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0) {
    throw new Error("Data produk tidak valid");
  }

  const style = categoryStyle(category);
  return db.prepare(
    `INSERT INTO products (id, name, category, price, stock, icon, color)
     VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM products), ?, ?, ?, ?, ?, ?)
     RETURNING id, name, category, price, stock, icon, color`,
  ).bind(
    name,
    category,
    price,
    stock,
    input.icon || style.icon,
    input.color || style.color,
  ).first();
};

const eventStream = (request, db) =>
  new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let previous = "";
      let stopped = false;

      const send = async () => {
        if (stopped) return;
        try {
          const payload = JSON.stringify(await getProducts(db));
          if (payload !== previous) {
            controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
            previous = payload;
          }
        } catch {
          controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ message: "Gagal memuat produk" })}\n\n`));
        }
      };

      await send();
      const timer = setInterval(send, 2000);
      request.signal.addEventListener("abort", () => {
        stopped = true;
        clearInterval(timer);
        controller.close();
      });
    },
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === "/" || url.pathname === "/health") {
      return json({ status: "ok", service: "ayoorder-api" });
    }

    if (url.pathname === "/api/products" && request.method === "GET") {
      return json(await getProducts(env.DB));
    }

    if (url.pathname === "/api/products" && request.method === "POST") {
      try {
        const input = await request.json();
        return json(await createProduct(env.DB, input), 201);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Data produk tidak valid" }, 400);
      }
    }

    if (url.pathname === "/api/events" && request.method === "GET") {
      return new Response(eventStream(request, env.DB), {
        headers: {
          ...corsHeaders,
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          "Connection": "keep-alive",
        },
      });
    }

    return json({ error: "Endpoint tidak ditemukan" }, 404);
  },
};
