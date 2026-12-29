async function request(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  getMe: () => request("/api/auth/me"),
  register: (payload) =>
    request("/api/auth/register", { method: "POST", body: JSON.stringify(payload) }),
  login: (payload) =>
    request("/api/auth/login", { method: "POST", body: JSON.stringify(payload) }),
  logout: () => request("/api/auth/logout", { method: "POST" }),

  getCategories: () => request("/api/categories"),
  getProducts: ({ category = "all", q = "", sort = "featured" } = {}) => {
    const params = new URLSearchParams();
    if (category && category !== "all") params.set("category", category);
    if (q.trim()) params.set("q", q.trim());
    if (sort && sort !== "featured") params.set("sort", sort);
    const qs = params.toString();
    return request(`/api/products${qs ? `?${qs}` : ""}`);
  },
  getProduct: (slug) => request(`/api/products/${encodeURIComponent(slug)}`),

  getCart: () => request("/api/cart"),
  addToCart: (productId, quantity = 1) =>
    request("/api/cart/items", {
      method: "POST",
      body: JSON.stringify({ productId, quantity }),
    }),
  updateCartItem: (productId, quantity) =>
    request(`/api/cart/items/${productId}`, {
      method: "PATCH",
      body: JSON.stringify({ quantity }),
    }),
  removeCartItem: (productId) =>
    request(`/api/cart/items/${productId}`, { method: "DELETE" }),

  getOrders: () => request("/api/orders"),
  getOrder: (orderNumber) =>
    request(`/api/orders/${encodeURIComponent(orderNumber)}`),
  placeOrder: (shipping) =>
    request("/api/orders", { method: "POST", body: JSON.stringify(shipping) }),
};
