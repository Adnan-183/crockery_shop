// Real storefront API client for the NestJS backend in crockery-backend.
//
// Verified against the backend controllers (read before writing this):
//   GET  /storefront/:storeSlug
//   GET  /storefront/:storeSlug/categories
//   GET  /storefront/:storeSlug/products?page&limit&search&categorySlug
//   GET  /storefront/:storeSlug/products/:slug
//   GET  /storefront/:storeSlug/cart
//   POST /storefront/:storeSlug/cart/items        {productVariantId, quantity}
//   PATCH /storefront/:storeSlug/cart/items/:itemId {quantity}
//   DELETE /storefront/:storeSlug/cart/items/:itemId
//   DELETE /storefront/:storeSlug/cart
//   POST /storefront/:storeSlug/checkout          CheckoutDto (COD only;
//        items come from the server cart cookie, NOT the request body)
//
// There is NO global /api prefix (src/main.ts) and the backend defaults to
// port 4000. The guest cart lives on the server in an httpOnly cookie, so
// every request here uses credentials:'include', and the backend must list
// the frontend origin in CORS_ORIGINS.
//
// Modes:
//  * LIVE — NEXT_PUBLIC_API_URL is set (e.g. http://localhost:4000).
//    Fetch failures THROW (ApiError) and the UI shows an error state.
//    Sample products are NEVER shown as if they were live.
//  * OFFLINE DEMO — NEXT_PUBLIC_API_URL is unset/empty. The sample
//    catalogue in lib/products.js is used, labelled as demo data in the
//    UI, and checkout is simulated (no order is placed). This is the only
//    place sample data is used.
//
// Backend pricing: variant.price is the BASE price and variant.discount
// is a percent off it. Effective price = price * (1 - discount/100),
// exactly as checkout.service.ts computes it. `oldPrice` below is the
// base price, shown struck-through only when discount > 0.
//
// The backend has NO product-level `material`, `rating`, `contents` or
// `care` fields, and no Material attribute is seeded. `material` is
// therefore read from a variant attribute named "Material" when present
// and is otherwise '—'. Colour is per-variant, not per-product.
import { PRODUCTS, CATEGORIES } from "./products";

const ENV_URL = (process.env.NEXT_PUBLIC_API_URL || "").trim();
export const API_URL = ENV_URL
  ? ENV_URL.replace(/\/+$/, "")
  : "http://localhost:4000";
export const STORE_SLUG = (
  process.env.NEXT_PUBLIC_STORE_SLUG || "irfan-crockery"
).trim() || "irfan-crockery";
export const IS_DEMO_MODE = !ENV_URL;

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    headers: { Accept: "application/json", ...(options.headers || {}) },
    ...options,
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const message =
      (body && typeof body.message === "string" && body.message) ||
      (body && Array.isArray(body.message) && body.message.join(", ")) ||
      (body && body.error) ||
      `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return body;
}

// Backend envelopes are {message, data, meta?}. Accept a bare array/object
// too, so a future unwrapped shape does not break the mapping.
function unwrap(body) {
  if (body && typeof body === "object" && "data" in body) return body.data;
  return body;
}
function unwrapList(body) {
  const data = unwrap(body);
  const meta = body && typeof body === "object" ? body.meta : undefined;
  return { data: Array.isArray(data) ? data : [], meta };
}

const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
// Piece count of a set size such as "24 pcs" or "6 pieces"; null for other
// sizes ("28 cm", "750 ml", "Standard"), which have no per-piece price.
export function parsePieces(size) {
  const m = String(size ?? "").match(/(\d+)\s*(?:pcs?|pieces?)\b/i);
  return m ? parseInt(m[1], 10) : null;
}
function effectivePrice(base, discount) {
  return Number((base * (1 - discount / 100)).toFixed(2));
}
function attrValue(attributes, name) {
  const hit = (attributes || []).find(
    (a) => String(a.name || "").toLowerCase() === name.toLowerCase(),
  );
  return hit ? hit.value : undefined;
}

export function mapProduct(raw, categoriesById = {}) {
  const category = categoriesById[raw.categoryId];
  const media = Array.isArray(raw.media) ? raw.media : [];
  const primary = media.find((m) => m.isPrimary) || media[0];
  const variants = (Array.isArray(raw.variants) ? raw.variants : []).map((v) => {
    const base = num(v.price);
    const discount = num(v.discount);
    return {
      id: v.id,
      variantId: v.id,
      name: v.name,
      sku: v.sku,
      size: v.size,
      pieces: parsePieces(v.size),
      color: v.color || null,
      stock: num(v.stock),
      basePrice: base,
      discount,
      price: effectivePrice(base, discount),
      oldPrice: discount > 0 ? base : undefined,
      attributes: v.attributes || [],
    };
  });
  const material =
    variants.map((v) => attrValue(v.attributes, "Material")).find(Boolean) ||
    "—";
  const colors = [...new Set(variants.map((v) => v.color).filter(Boolean))];
  const stocks = variants.map((v) => v.stock);
  return {
    id: raw.id,
    slug: raw.slug,
    name: raw.name,
    description: raw.description || "",
    categoryId: raw.categoryId,
    category: category ? category.name : "—",
    categorySlug: category ? category.slug : null,
    material,
    colors,
    image: primary ? primary.url : "",
    imageAlt: primary ? primary.altText || raw.name : raw.name,
    // No rating / contents / care in the backend public shape.
    rating: undefined,
    contents: [],
    care: "",
    stock: stocks.length ? Math.min(...stocks) : 0,
    variants,
    createdAt: raw.createdAt,
  };
}

function demoCategoryMap() {
  return Object.fromEntries(
    CATEGORIES.map((name, i) => [
      `demo-${i}`,
      { id: `demo-${i}`, name, slug: name.toLowerCase().replace(/\s+/g, "-") },
    ]),
  );
}

// Convert the sample catalogue to the same mapped shape the live API
// produces, so ProductCard/ProductModal need only one shape. Demo variants
// use the product's first colour and the demo's selling price (no discount
// recomputation: the demo price IS the selling price).
export function mapDemoProduct(p) {
  const categoryEntry = Object.entries(demoCategoryMap()).find(
    ([, c]) => c.name === p.category,
  );
  return {
    id: p.id,
    slug: p.id,
    name: p.name,
    description: p.description || "",
    categoryId: categoryEntry ? categoryEntry[0] : "demo",
    category: p.category,
    categorySlug: categoryEntry ? categoryEntry[1].slug : null,
    material: p.material || "—",
    colors: p.colors || [],
    image: p.image || "",
    imageAlt: p.name,
    rating: p.rating,
    contents: p.contents || [],
    care: p.care || "",
    stock: p.stock ?? 0,
    variants: (p.variants || []).map((v, i) => ({
      id: `demo-${p.id}-${i}`,
      variantId: `demo-${p.id}-${i}`,
      name: `${p.name} - ${v.pieces} pcs`,
      sku: `DEMO-${p.id}-${v.pieces}`,
      size: `${v.pieces} pcs`,
      pieces: v.pieces,
      color: (p.colors || [])[0] || null,
      stock: p.stock ?? 0,
      basePrice: v.oldPrice || v.price,
      discount: v.oldPrice
        ? Math.round((1 - v.price / v.oldPrice) * 100)
        : 0,
      price: v.price,
      oldPrice: v.oldPrice,
      attributes: [],
      demo: true,
    })),
    createdAt: undefined,
    demo: true,
  };
}

export async function getStore() {
  if (IS_DEMO_MODE) {
    return {
      slug: STORE_SLUG,
      name: "Irfan Crockery",
      description: "Sample store — offline demo data.",
      currency: "PKR",
      timezone: "Asia/Karachi",
      whatsapp: process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "923001234567",
      advancePayment: null,
      demo: true,
    };
  }
  const body = await request(`/storefront/${STORE_SLUG}`);
  return unwrap(body);
}

export async function getCategories() {
  if (IS_DEMO_MODE) {
    return {
      categories: Object.values(demoCategoryMap()),
      meta: { total: CATEGORIES.length, page: 1, limit: CATEGORIES.length, totalPages: 1 },
    };
  }
  const body = await request(
    `/storefront/${STORE_SLUG}/categories?limit=50`,
  );
  const { data, meta } = unwrapList(body);
  return { categories: data, meta };
}

export async function getProducts(
  { search = "", categorySlug = "", page = 1, limit = 20 } = {},
  categories = [],
) {
  if (IS_DEMO_MODE) {
    const q = search.toLowerCase();
    const all = PRODUCTS.map(mapDemoProduct);
    const filtered = all.filter((p) => {
      const okQ =
        !q ||
        `${p.name} ${p.category} ${p.material}`.toLowerCase().includes(q);
      const okC = !categorySlug || p.categorySlug === categorySlug;
      return okQ && okC;
    });
    return {
      products: filtered,
      meta: { total: filtered.length, page: 1, limit: filtered.length, totalPages: 1 },
    };
  }
  let cats = categories;
  if (!cats.length) {
    try {
      cats = (await getCategories()).categories;
    } catch {
      cats = [];
    }
  }
  const byId = Object.fromEntries(cats.map((c) => [c.id, c]));
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (search) params.set("search", search);
  if (categorySlug) params.set("categorySlug", categorySlug);
  const body = await request(
    `/storefront/${STORE_SLUG}/products?${params.toString()}`,
  );
  const { data, meta } = unwrapList(body);
  return { products: data.map((p) => mapProduct(p, byId)), meta };
}

export async function getProductBySlug(slug) {
  if (IS_DEMO_MODE) {
    const found = PRODUCTS.find((p) => p.id === slug);
    if (!found) throw new ApiError("Product not found", 404);
    return mapDemoProduct(found);
  }
  const cats = (await getCategories()).categories;
  const byId = Object.fromEntries(cats.map((c) => [c.id, c]));
  const body = await request(`/storefront/${STORE_SLUG}/products/${slug}`);
  return mapProduct(unwrap(body), byId);
}

export function mapCart(raw) {
  const items = (raw.items || []).map((item) => {
    const pricing = item.pricing || {};
    return {
      id: item.id,
      key: item.id,
      itemId: item.id,
      quantity: item.quantity,
      qty: item.quantity,
      productVariantId: item.variant?.id,
      variantName: item.variant?.name,
      sku: item.variant?.sku,
      size: item.variant?.size,
      pieces: parsePieces(item.variant?.size),
      color: item.variant?.color || null,
      name: item.product?.name || "",
      slug: item.product?.slug,
      image: item.product?.image?.url || "",
      price: num(pricing.effectiveUnitPrice),
      basePrice: num(pricing.baseUnitPrice),
      discountPercent: num(pricing.discountPercent),
      lineTotal: num(pricing.lineTotal),
      availableQuantity: item.availableQuantity ?? null,
      isPurchasable: item.isPurchasable !== false,
      unavailableReason: item.unavailableReason || null,
    };
  });
  return {
    store: raw.store || null,
    items,
    itemCount: raw.itemCount ?? items.reduce((s, i) => s + i.qty, 0),
    subtotal: num(raw.subtotal),
    raw,
  };
}

export async function getCart() {
  if (IS_DEMO_MODE) {
    return { store: null, items: [], itemCount: 0, subtotal: 0, demo: true };
  }
  const body = await request(`/storefront/${STORE_SLUG}/cart`);
  return mapCart(unwrap(body));
}

export async function addToCart(productVariantId, quantity = 1) {
  if (IS_DEMO_MODE) throw new ApiError("Demo mode: cart is local only", 400);
  const body = await request(`/storefront/${STORE_SLUG}/cart/items`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productVariantId, quantity }),
  });
  return mapCart(unwrap(body));
}

export async function updateCartItem(itemId, quantity) {
  if (IS_DEMO_MODE) throw new ApiError("Demo mode: cart is local only", 400);
  const body = await request(`/storefront/${STORE_SLUG}/cart/items/${itemId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quantity }),
  });
  return mapCart(unwrap(body));
}

export async function removeCartItem(itemId) {
  if (IS_DEMO_MODE) throw new ApiError("Demo mode: cart is local only", 400);
  const body = await request(`/storefront/${STORE_SLUG}/cart/items/${itemId}`, {
    method: "DELETE",
  });
  return mapCart(unwrap(body));
}

export async function clearCart() {
  if (IS_DEMO_MODE) return { store: null, items: [], itemCount: 0, subtotal: 0, demo: true };
  const body = await request(`/storefront/${STORE_SLUG}/cart`, {
    method: "DELETE",
  });
  return mapCart(unwrap(body));
}

export function newCheckoutKey() {
  // Allowed by CheckoutDto: /^[A-Za-z0-9._~-]+$/, 8-128 chars.
  const uuid =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `key-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return uuid;
}

// NOTE: the backend ValidationPipe uses forbidNonWhitelisted, so this body
// must contain ONLY CheckoutDto fields. Items/totals/gift/notes are NOT
// sent — items come from the server cart cookie, and totals/shipping are
// computed by the backend (shippingAmount is 0 there).
export async function createCheckout({
  firstName,
  lastName,
  phone,
  email,
  shippingAddress,
  checkoutKey,
  advancePayment,
}) {
  if (IS_DEMO_MODE) {
    await new Promise((r) => setTimeout(r, 400));
    return { orderNumber: null, demo: true, message: "Demo mode — no order was placed." };
  }
  const body = {
    firstName,
    ...(lastName ? { lastName } : {}),
    phone,
    ...(email ? { email } : {}),
    shippingAddress: {
      addressLine1: shippingAddress.addressLine1,
      ...(shippingAddress.addressLine2
        ? { addressLine2: shippingAddress.addressLine2 }
        : {}),
      city: shippingAddress.city,
      ...(shippingAddress.stateProvince
        ? { stateProvince: shippingAddress.stateProvince }
        : {}),
      ...(shippingAddress.postalCode
        ? { postalCode: shippingAddress.postalCode }
        : {}),
      country: "PK",
    },
    paymentMethod: "COD",
    checkoutKey,
    ...(advancePayment ? { advancePayment } : {}),
  };
  const res = await request(`/storefront/${STORE_SLUG}/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = unwrap(res);
  return {
    orderNumber: data.orderNumber,
    status: data.status,
    total: data.total,
    items: data.items || [],
    raw: data,
  };
}

// Backwards-compatible name used by older demo code. Do not use for new
// code: it throws in live mode on failure instead of falling back.
export async function createOrder(order) {
  return createCheckout(order);
}
