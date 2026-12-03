// Backend connection layer.
//
// TODO — connect to your backend:
// 1. Create .env.local from .env.example and set NEXT_PUBLIC_API_URL,
//    e.g. NEXT_PUBLIC_API_URL=http://localhost:5000/api
// 2. Make your backend return the same product shape as lib/products.js:
//    { id, name, category, material, rating, stock, colors[], image,
//      description, contents[], care, variants: [{ pieces, price, oldPrice? }] }
// 3. Accept POST /orders with { customer, items, totals } and return
//    { orderNumber }.
//
// Until then every function falls back to the sample data, so the
// storefront works standalone for the client demo.
import { PRODUCTS } from "./products";

const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "");

export async function getProducts() {
  if (!API_URL) return PRODUCTS;
  try {
    const res = await fetch(`${API_URL}/products`, { cache: "no-store" });
    if (!res.ok) throw new Error("products fetch failed");
    const data = await res.json();
    return Array.isArray(data) ? data : data.products || PRODUCTS;
  } catch {
    return PRODUCTS;
  }
}

export async function createOrder(order) {
  if (!API_URL) {
    await new Promise((r) => setTimeout(r, 600));
    return { orderNumber: `TC-${Math.floor(1000 + Math.random() * 9000)}` };
  }
  const res = await fetch(`${API_URL}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(order),
  });
  if (!res.ok) throw new Error("order failed");
  return res.json();
}
