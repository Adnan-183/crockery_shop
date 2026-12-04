// Owner admin API client. Reuses ONLY endpoints verified in the backend
// controllers/DTOs — no invented endpoints.
//
// Auth is cookie-based: POST /auth/login sets httpOnly accessToken /
// refreshToken cookies (auth-cookies.ts). There is NO token in
// localStorage. Every request uses credentials:'include' and the
// backend must list the frontend origin in CORS_ORIGINS.
//   POST /auth/login  {email, password} -> {message} (+ cookies)
//   GET  /auth/me     -> {data:{user:{...}, stores:[{id,name,slug,isActive,role,accessType}]}}
//   POST /auth/logout
//
// Admin routes are /stores/:storeId/... where storeId is the store UUID
// from /auth/me (StoreContextGuard resolves it by id, not slug).
// Mutations require OWNER/ADMIN (StoreRoleGuard); reads require a
// StoreUser membership (or SuperAdmin platform access).
//
// Response envelopes are {message, data, meta?} or {message, data,
// pagination:{...}} for the admin product list. Unwrap defensively.
// Admin always talks to the real backend — there is no offline demo
// mode for the owner area. Deliberately defined here (not imported from
// ./api.js) so this branch builds standalone on main, where api.js is
// still the old stub; after merging feat/storefront-api-client both
// modules read the same NEXT_PUBLIC_API_URL with the same default.
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");

export class AdminApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "AdminApiError";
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
    throw new AdminApiError(message, res.status);
  }
  return body;
}
function unwrap(body) {
  if (body && typeof body === "object" && "data" in body) return body.data;
  return body;
}
function unwrapList(body) {
  const data = unwrap(body);
  const meta = body && typeof body === "object" ? body.meta || body.pagination : undefined;
  return { data: Array.isArray(data) ? data : [], meta };
}
function json(method, payload) {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  };
}
const q = (params) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== "" && v !== null) p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
};

// --- Auth ---
export async function adminLogin(email, password) {
  await request("/auth/login", json("POST", { email, password }));
  return getMe();
}
export async function adminLogout() {
  await request("/auth/logout", { method: "POST" });
}
export async function getMe() {
  const body = await request("/auth/me");
  return unwrap(body); // {user, stores}
}

// --- Products (admin) ---
export async function listAdminProducts(storeId, { page = 1, limit = 20, search = "", sortOrder } = {}) {
  const body = await request(`/stores/${storeId}/products${q({ page, limit, search, sortOrder })}`);
  return unwrapList(body);
}
export async function getAdminProduct(storeId, productId) {
  return unwrap(await request(`/stores/${storeId}/products/${productId}`));
}
export async function createAdminProduct(storeId, payload) {
  // payload: {title, description?, categoryId, productVariants:[{name,price,sku,size,color?,discount?,stock}]}
  return unwrap(await request(`/stores/${storeId}/products`, json("POST", payload)));
}
export async function updateAdminProduct(storeId, productId, payload) {
  // payload: {name?, description?, categoryId?} — omitted = unchanged.
  return unwrap(await request(`/stores/${storeId}/products/${productId}`, json("PATCH", payload)));
}
export async function deleteAdminProduct(storeId, productId) {
  await request(`/stores/${storeId}/products/${productId}`, { method: "DELETE" });
}
export async function addAdminVariant(storeId, productId, payload) {
  // payload: {name, price, sku, size, color?, discount?, stock}
  return unwrap(await request(`/stores/${storeId}/products/${productId}/variants`, json("POST", payload)));
}
export async function updateAdminVariant(storeId, productId, variantId, payload) {
  // payload: {name?, price?, sku?, discount?, size?, color?} — NO stock
  // (stock changes only through the inventory ledger).
  return unwrap(await request(`/stores/${storeId}/products/${productId}/variants/${variantId}`, json("PATCH", payload)));
}
export async function deleteAdminVariant(storeId, productId, variantId) {
  await request(`/stores/${storeId}/products/${productId}/variants/${variantId}`, { method: "DELETE" });
}

// --- Product media (URL-based; see CreateProductMediaDto) ---
export async function listProductMedia(storeId, productId) {
  return unwrapList(await request(`/stores/${storeId}/products/${productId}/media`));
}
export async function addProductMedia(storeId, productId, payload) {
  // payload: {url, altText?, sortOrder?, isPrimary?}
  return unwrap(await request(`/stores/${storeId}/products/${productId}/media`, json("POST", payload)));
}
export async function deleteProductMedia(storeId, productId, mediaId) {
  await request(`/stores/${storeId}/products/${productId}/media/${mediaId}`, { method: "DELETE" });
}

// --- Inventory ---
// POST :variantId/adjust {quantity: signed delta, reason?}. Positive adds
// stock, negative removes it. There is no "set stock to N" endpoint.
export async function adjustInventory(storeId, variantId, quantity, reason) {
  const payload = { quantity };
  if (reason) payload.reason = reason;
  return unwrap(await request(`/stores/${storeId}/inventory/${variantId}/adjust`, json("POST", payload)));
}
export async function getInventory(storeId, { page = 1, limit = 50, search = "", stock } = {}) {
  const body = await request(`/stores/${storeId}/inventory${q({ page, limit, search, stock })}`);
  return unwrapList(body);
}

// --- Categories (admin) ---
export async function listAdminCategories(storeId, { page = 1, limit = 50, search = "" } = {}) {
  const body = await request(`/stores/${storeId}/categories${q({ page, limit, search })}`);
  return unwrapList(body);
}
export async function createAdminCategory(storeId, payload) {
  // payload: {name, slug, description?, imageUrl?, parentId?, isActive?, sortOrder?}
  return unwrap(await request(`/stores/${storeId}/categories`, json("POST", payload)));
}
export async function updateAdminCategory(storeId, categoryId, payload) {
  return unwrap(await request(`/stores/${storeId}/categories/${categoryId}`, json("PATCH", payload)));
}
export async function deleteAdminCategory(storeId, categoryId) {
  await request(`/stores/${storeId}/categories/${categoryId}`, { method: "DELETE" });
}

// --- Orders (store) ---
// List shape (StoreOrderService.formatSummary): {id, orderNumber, status,
// paymentMethod, paymentStatus, customer:{name,firstName,lastName,phone,email},
// currency, total, isLegacy, preorderShipsFrom, advancePayment, createdAt,
// updatedAt, itemCount, totalQuantity}. Detail adds shippingAddress, items,
// totals, allowedTransitions, canCancel.
export const MERCHANT_STATUSES = ["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED"];
export async function listStoreOrders(storeId, { page = 1, limit = 20, search = "", status, source } = {}) {
  const body = await request(`/stores/${storeId}/orders${q({ page, limit, search, status, source })}`);
  return unwrapList(body);
}
// Staff-entered order (WhatsApp / phone / in-store). Body: {source, orderKey,
// firstName, lastName?, phone, email?, shippingAddress, note?, items:
// [{productVariantId, quantity}], advancePayment?: {method, reference, amount}}.
// Prices come from the server. Reusing orderKey on a retry returns the same
// order instead of creating a second one.
export const ORDER_SOURCES = [["WHATSAPP", "WhatsApp"], ["PHONE", "Phone call"], ["IN_STORE", "In-store"]];
export async function createStoreOrder(storeId, payload) {
  return unwrap(await request(`/stores/${storeId}/orders`, json("POST", payload)));
}
export async function getStoreOrder(storeId, orderId) {
  return unwrap(await request(`/stores/${storeId}/orders/${orderId}`));
}
export async function updateOrderStatus(storeId, orderId, status) {
  return unwrap(await request(`/stores/${storeId}/orders/${orderId}/status`, json("PATCH", { status })));
}
export async function cancelOrder(storeId, orderId, reason) {
  const payload = reason ? { reason } : {};
  return unwrap(await request(`/stores/${storeId}/orders/${orderId}/cancel`, json("POST", payload)));
}
export async function reviewAdvancePayment(storeId, orderId, decision, note) {
  // decision: 'VERIFIED' | 'REJECTED' (ReviewAdvancePaymentDto, verified
  // from store-order.controller.ts). Only SUBMITTED advances can be reviewed.
  const payload = { decision };
  if (note) payload.note = note;
  return unwrap(await request(`/stores/${storeId}/orders/${orderId}/advance-payment`, json("PATCH", payload)));
}

// --- Store settings ---
// Contract is deliberately small (STORE_SETTINGS_SELECT): only
// {storeId, currency, timezone, preorderShipsFrom,
// advancePaymentPercent, advancePaymentAccounts}. Contact/WhatsApp/
// branding fields are NOT writable here — do not offer them as editable.
export async function getStoreSettings(storeId) {
  return unwrap(await request(`/stores/${storeId}/settings`));
}
export async function updateStoreSettings(storeId, payload) {
  return unwrap(await request(`/stores/${storeId}/settings`, json("PATCH", payload)));
}
