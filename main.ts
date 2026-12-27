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

type Product = {
  id: number;
  name: string;
  category: string;
  price: number;
  stock: number;
  icon: string;
  color: string;
};

const kv = await Deno.openKv();
const productsKey = ["ayoorder", "products"];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const getProducts = async (): Promise<Product[]> => {
  const result = await kv.get<Product[]>(productsKey);
  if (Array.isArray(result.value)) return result.value;
  await kv.set(productsKey, initialProducts);
  return initialProducts;
};

const categoryStyle = (category: string) => {
  const styles: Record<string, { icon: string; color: string }> = {
    Makanan: { icon: "🍽️", color: "#f6d6b9" },
    Minuman: { icon: "🥤", color: "#d8c1af" },
    Cemilan: { icon: "🍟", color: "#f6dfa0" },
  };
  return styles[category] || { icon: "🍽️", color: "#dfe8e3" };
};

const createProduct = (input: Record<string, unknown>, products: Product[]): Product => {
  const name = String(input.name || "").trim();
  const category = String(input.category || input.cat || "Makanan").trim();
  const price = Number(input.price);
  const stock = Number(input.stock);

  if (!name || !Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0) {
    throw new Error("Data produk tidak valid");
  }

  const style = categoryStyle(category);
  return {
    id: Math.max(0, ...products.map((item) => item.id)) + 1,
    name,
    category,
    price,
    stock,
    icon: String(input.icon || style.icon),
    color: String(input.color || style.color),
  };
};

const eventStream = (request: Request) =>
  new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let previous = "";
      let stopped = false;

      const send = async () => {
        if (stopped) return;
        try {
          const products = await getProducts();
          const payload = JSON.stringify(products);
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

const handler = async (request: Request): Promise<Response> => {
  const url = new URL(request.url);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (url.pathname === "/" || url.pathname === "/health") {
    return json({ status: "ok", service: "ayoorder-api" });
  }

  if (url.pathname === "/api/products" && request.method === "GET") {
    return json(await getProducts());
  }

  if (url.pathname === "/api/products" && request.method === "POST") {
    try {
      const input = await request.json() as Record<string, unknown>;
      const products = await getProducts();
      const product = createProduct(input, products);
      await kv.set(productsKey, [...products, product]);
      return json(product, 201);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Data produk tidak valid" }, 400);
    }
  }

  if (url.pathname === "/api/events" && request.method === "GET") {
    return new Response(eventStream(request), {
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
      },
    });
  }

  return json({ error: "Endpoint tidak ditemukan" }, 404);
};

Deno.serve(handler);
