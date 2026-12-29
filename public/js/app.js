import { api } from "./api.js";

const GUEST_CART_KEY = "kestrel_guest_cart_v1";
const FREE_SHIPPING_THRESHOLD_CENTS = 12000;
const STANDARD_SHIPPING_CENTS = 900;
const TAX_RATE = 0.08;

const state = {
  user: null,
  categories: [],
  products: [],
  allProductsById: new Map(),
  cart: { items: [], summary: emptySummary() },
  filters: {
    category: "all",
    q: "",
    sort: "featured",
  },
  authMode: "login",
  pendingAfterAuth: null,
};

const els = {
  main: document.getElementById("main-content"),
  accountBtn: document.getElementById("account-btn"),
  cartBtn: document.getElementById("cart-btn"),
  cartCount: document.getElementById("cart-count"),
  cartBackdrop: document.getElementById("cart-backdrop"),
  cartDrawer: document.getElementById("cart-drawer"),
  cartCloseBtn: document.getElementById("cart-close-btn"),
  cartShippingBar: document.getElementById("cart-shipping-bar"),
  cartItemsContainer: document.getElementById("cart-items-container"),
  cartFooter: document.getElementById("cart-footer"),
  authBackdrop: document.getElementById("auth-backdrop"),
  authModal: document.getElementById("auth-modal"),
  authCloseBtn: document.getElementById("auth-close-btn"),
  authTitle: document.getElementById("auth-modal-title"),
  authForm: document.getElementById("auth-form"),
  authNameGroup: document.getElementById("auth-name-group"),
  authName: document.getElementById("auth-name"),
  authEmail: document.getElementById("auth-email"),
  authPassword: document.getElementById("auth-password"),
  authError: document.getElementById("auth-error"),
  authSubmitBtn: document.getElementById("auth-submit-btn"),
  toastRegion: document.getElementById("toast-region"),
};

function emptySummary() {
  return {
    itemCount: 0,
    subtotalCents: 0,
    shippingCents: 0,
    taxCents: 0,
    totalCents: 0,
    freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
    freeShippingRemainingCents: FREE_SHIPPING_THRESHOLD_CENTS,
  };
}

function formatMoney(cents) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function showToast(message, isError = false) {
  const node = document.createElement("div");
  node.className = `toast${isError ? " is-error" : ""}`;
  node.textContent = message;
  els.toastRegion.appendChild(node);
  setTimeout(() => {
    node.remove();
  }, 3200);
}

function loadGuestCartRaw() {
  try {
    const raw = localStorage.getItem(GUEST_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveGuestCartRaw(entries) {
  localStorage.setItem(GUEST_CART_KEY, JSON.stringify(entries));
}

function clearGuestCartRaw() {
  localStorage.removeItem(GUEST_CART_KEY);
}

function computeClientCart() {
  const raw = loadGuestCartRaw();
  const items = [];
  for (const entry of raw) {
    const prod = state.allProductsById.get(entry.productId);
    if (!prod || prod.stockQty <= 0) continue;
    const qty = Math.min(entry.quantity, prod.stockQty);
    items.push({
      productId: prod.id,
      slug: prod.slug,
      sku: prod.sku,
      name: prod.name,
      subtitle: prod.subtitle,
      priceCents: prod.priceCents,
      stockQty: prod.stockQty,
      imageUrl: prod.imageUrl,
      quantity: qty,
      lineTotalCents: prod.priceCents * qty,
    });
  }

  const subtotalCents = items.reduce((s, i) => s + i.lineTotalCents, 0);
  const shippingCents =
    subtotalCents === 0 || subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
      ? 0
      : STANDARD_SHIPPING_CENTS;
  const taxCents = Math.round(subtotalCents * TAX_RATE);
  const totalCents = subtotalCents + shippingCents + taxCents;
  const itemCount = items.reduce((s, i) => s + i.quantity, 0);

  return {
    items,
    summary: {
      itemCount,
      subtotalCents,
      shippingCents,
      taxCents,
      totalCents,
      freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
      freeShippingRemainingCents: Math.max(0, FREE_SHIPPING_THRESHOLD_CENTS - subtotalCents),
    },
  };
}

async function syncCart() {
  if (state.user) {
    state.cart = await api.getCart();
  } else {
    state.cart = computeClientCart();
  }
  renderCartUI();
}

async function addItemToBag(productId, quantity = 1) {
  const prod = state.allProductsById.get(productId);
  if (state.user) {
    try {
      state.cart = await api.addToCart(productId, quantity);
      renderCartUI();
      showToast(`Added ${prod ? prod.name : "item"} to bag`);
      openCartDrawer();
    } catch (err) {
      showToast(err.message, true);
    }
    return;
  }

  if (!prod) return;
  const raw = loadGuestCartRaw();
  const existing = raw.find((i) => i.productId === productId);
  const nextQty = (existing ? existing.quantity : 0) + quantity;
  if (nextQty > prod.stockQty) {
    showToast(`Only ${prod.stockQty} left in stock for ${prod.name}.`, true);
    return;
  }
  if (existing) existing.quantity = nextQty;
  else raw.push({ productId, quantity });
  saveGuestCartRaw(raw);
  state.cart = computeClientCart();
  renderCartUI();
  showToast(`Added ${prod.name} to bag`);
  openCartDrawer();
}

async function updateBagQuantity(productId, quantity) {
  if (state.user) {
    try {
      state.cart =
        quantity <= 0
          ? await api.removeCartItem(productId)
          : await api.updateCartItem(productId, quantity);
      renderCartUI();
      if (window.location.pathname === "/checkout") renderCheckoutView();
    } catch (err) {
      showToast(err.message, true);
    }
    return;
  }

  const prod = state.allProductsById.get(productId);
  let raw = loadGuestCartRaw();
  if (quantity <= 0) {
    raw = raw.filter((i) => i.productId !== productId);
  } else {
    if (prod && quantity > prod.stockQty) {
      showToast(`Only ${prod.stockQty} available.`, true);
      return;
    }
    const existing = raw.find((i) => i.productId === productId);
    if (existing) existing.quantity = quantity;
  }
  saveGuestCartRaw(raw);
  state.cart = computeClientCart();
  renderCartUI();
  if (window.location.pathname === "/checkout") renderCheckoutView();
}

function renderHeader() {
  const path = window.location.pathname;
  document.querySelectorAll(".nav-link").forEach((link) => {
    const target = link.getAttribute("data-nav");
    const active =
      target === "/" ? path === "/" || path.startsWith("/product/") : path.startsWith(target);
    link.classList.toggle("is-active", active);
  });

  if (state.user) {
    const first = state.user.fullName.split(" ")[0];
    els.accountBtn.textContent = `${first} · Sign out`;
    els.accountBtn.title = `Signed in as ${state.user.email}`;
  } else {
    els.accountBtn.textContent = "Sign in";
    els.accountBtn.title = "Sign in or create an account";
  }
}

function openCartDrawer() {
  els.cartBackdrop.hidden = false;
  els.cartDrawer.hidden = false;
  els.cartCloseBtn.focus();
}

function closeCartDrawer() {
  els.cartBackdrop.hidden = true;
  els.cartDrawer.hidden = true;
}

function renderCartUI() {
  const { items, summary } = state.cart;
  els.cartCount.textContent = String(summary.itemCount);

  if (summary.subtotalCents === 0) {
    els.cartShippingBar.innerHTML = `<span>Free standard shipping on orders over ${formatMoney(
      summary.freeShippingThresholdCents
    )}.</span>`;
  } else if (summary.freeShippingRemainingCents === 0) {
    els.cartShippingBar.innerHTML = `
      <span>Your order qualifies for free standard shipping.</span>
      <div class="shipping-progress"><div class="shipping-progress-fill" style="width:100%"></div></div>
    `;
  } else {
    const pct = Math.min(
      100,
      Math.round((summary.subtotalCents / summary.freeShippingThresholdCents) * 100)
    );
    els.cartShippingBar.innerHTML = `
      <span>Add <strong class="mono">${formatMoney(
        summary.freeShippingRemainingCents
      )}</strong> more for free shipping.</span>
      <div class="shipping-progress"><div class="shipping-progress-fill" style="width:${pct}%"></div></div>
    `;
  }

  if (items.length === 0) {
    els.cartItemsContainer.innerHTML = `
      <div class="empty-state" style="border:0;padding:2.5rem 0.5rem;">
        <h2>Your bag is empty</h2>
        <p>Add an object from the catalog to start an order.</p>
        <button type="button" class="btn btn-secondary" data-action="close-cart">Continue browsing</button>
      </div>
    `;
    els.cartFooter.innerHTML = "";
    return;
  }

  els.cartItemsContainer.innerHTML = items
    .map(
      (item) => `
      <div class="cart-item">
        <a href="/product/${escapeHtml(item.slug)}" data-nav="/product/${escapeHtml(item.slug)}">
          <img class="cart-item-img" src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(
        item.name
      )}" />
        </a>
        <div>
          <div class="cart-item-top">
            <a class="cart-item-name" href="/product/${escapeHtml(
              item.slug
            )}" data-nav="/product/${escapeHtml(item.slug)}">${escapeHtml(item.name)}</a>
            <span class="mono">${formatMoney(item.lineTotalCents)}</span>
          </div>
          <div style="font-size:0.82rem;color:var(--muted);margin-top:0.15rem;">
            ${formatMoney(item.priceCents)} each
          </div>
          <div class="cart-item-actions">
            <div class="qty-stepper" aria-label="Quantity for ${escapeHtml(item.name)}">
              <button type="button" data-cart-dec="${item.productId}" aria-label="Decrease quantity">&minus;</button>
              <span>${item.quantity}</span>
              <button type="button" data-cart-inc="${item.productId}" aria-label="Increase quantity" ${
        item.quantity >= item.stockQty ? "disabled" : ""
      }>+</button>
            </div>
            <button type="button" class="link-danger" data-cart-remove="${item.productId}">Remove</button>
          </div>
        </div>
      </div>
    `
    )
    .join("");

  els.cartFooter.innerHTML = `
    <div class="summary-rows">
      <div class="summary-row"><span>Subtotal</span><span class="mono">${formatMoney(
        summary.subtotalCents
      )}</span></div>
      <div class="summary-row"><span>Shipping</span><span class="mono">${
        summary.shippingCents === 0 ? "Free" : formatMoney(summary.shippingCents)
      }</span></div>
      <div class="summary-row"><span>Estimated tax (8%)</span><span class="mono">${formatMoney(
        summary.taxCents
      )}</span></div>
      <div class="summary-row is-total"><span>Total</span><span class="mono">${formatMoney(
        summary.totalCents
      )}</span></div>
    </div>
    <button type="button" class="btn btn-primary btn-block" data-action="go-checkout">
      Proceed to checkout
    </button>
  `;
}

function openAuthModal(mode = "login", afterAuth = null) {
  state.authMode = mode;
  state.pendingAfterAuth = afterAuth;
  updateAuthModalMode();
  els.authError.hidden = true;
  els.authError.textContent = "";
  els.authBackdrop.hidden = false;
  els.authModal.hidden = false;
  (mode === "register" ? els.authName : els.authEmail).focus();
}

function closeAuthModal() {
  els.authBackdrop.hidden = true;
  els.authModal.hidden = true;
  state.pendingAfterAuth = null;
}

function updateAuthModalMode() {
  const isRegister = state.authMode === "register";
  els.authTitle.textContent = isRegister ? "Create account" : "Sign in";
  els.authSubmitBtn.textContent = isRegister ? "Create account" : "Sign in";
  els.authNameGroup.hidden = !isRegister;
  els.authName.required = isRegister;
  els.authPassword.autocomplete = isRegister ? "new-password" : "current-password";

  document.querySelectorAll("[data-auth-tab]").forEach((tab) => {
    const active = tab.getAttribute("data-auth-tab") === state.authMode;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  });
}

function renderProductCard(p) {
  let stockHtml = `<span class="stock-label">${p.stockQty} in stock</span>`;
  if (p.stockQty === 0) stockHtml = `<span class="stock-label is-out">Out of stock</span>`;
  else if (p.stockQty <= 6) stockHtml = `<span class="stock-label is-low">Only ${p.stockQty} left</span>`;

  return `
    <article class="product-card">
      <a class="product-media" href="/product/${escapeHtml(p.slug)}" data-nav="/product/${escapeHtml(
    p.slug
  )}">
        <img src="${escapeHtml(p.imageUrl)}" alt="${escapeHtml(p.name)}" loading="lazy" />
        ${p.badge ? `<span class="product-badge">${escapeHtml(p.badge)}</span>` : ""}
      </a>
      <div class="product-body">
        <div class="product-top">
          <h3 class="product-title">
            <a href="/product/${escapeHtml(p.slug)}" data-nav="/product/${escapeHtml(
    p.slug
  )}">${escapeHtml(p.name)}</a>
          </h3>
          <span class="product-price">${formatMoney(p.priceCents)}</span>
        </div>
        <p class="product-subtitle">${escapeHtml(p.subtitle)}</p>
        <div class="product-footer">
          ${stockHtml}
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-quick-add="${p.id}"
            ${p.stockQty === 0 ? "disabled" : ""}
          >
            ${p.stockQty === 0 ? "Sold out" : "Add to bag"}
          </button>
        </div>
      </div>
    </article>
  `;
}

async function renderCatalogView() {
  const { products } = await api.getProducts(state.filters);
  state.products = products;

  const flagship =
    state.allProductsById.size > 0
      ? [...state.allProductsById.values()].find((p) => p.slug === "monolith-pen") ||
        [...state.allProductsById.values()][0]
      : products[0];

  const categoryPills = [
    `<button type="button" class="pill ${
      state.filters.category === "all" ? "is-active" : ""
    }" data-category="all">All objects</button>`,
    ...state.categories.map(
      (c) => `
      <button type="button" class="pill ${
        state.filters.category === c.slug ? "is-active" : ""
      }" data-category="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</button>
    `
    ),
  ].join("");

  els.main.innerHTML = `
    <section class="hero">
      <div class="container hero-grid">
        <div class="hero-copy">
          <h1>Precision objects for focused work.</h1>
          <p>
            Machined titanium desk instruments, high-fired studio ceramics, and weatherproof carry—made in small runs with transparent materials and honest hardware.
          </p>
          <div class="hero-actions">
            <a href="#catalog" class="btn btn-primary">Browse catalog</a>
            ${
              flagship
                ? `<a href="/product/${escapeHtml(flagship.slug)}" data-nav="/product/${escapeHtml(
                    flagship.slug
                  )}" class="btn btn-secondary">Inspect ${escapeHtml(flagship.name)}</a>`
                : ""
            }
          </div>
        </div>
        ${
          flagship
            ? `
          <a class="hero-stage" href="/product/${escapeHtml(
            flagship.slug
          )}" data-nav="/product/${escapeHtml(flagship.slug)}">
            <img src="${escapeHtml(flagship.imageUrl)}" alt="${escapeHtml(flagship.name)}" />
            <div class="hero-caption">
              <span><strong>${escapeHtml(flagship.name)}</strong> — ${escapeHtml(
                flagship.category.name
              )}</span>
              <span class="mono">${formatMoney(flagship.priceCents)}</span>
            </div>
          </a>
        `
            : ""
        }
      </div>
    </section>

    <section id="catalog" class="catalog-section">
      <div class="container">
        <div class="catalog-toolbar">
          <div class="category-pills" role="group" aria-label="Filter by category">
            ${categoryPills}
          </div>
          <div class="toolbar-right">
            <input
              type="search"
              id="catalog-search"
              class="search-input"
              placeholder="Search objects…"
              value="${escapeHtml(state.filters.q)}"
              aria-label="Search catalog"
            />
            <select id="catalog-sort" class="sort-select" aria-label="Sort products">
              <option value="featured" ${
                state.filters.sort === "featured" ? "selected" : ""
              }>Sort: Featured</option>
              <option value="price_asc" ${
                state.filters.sort === "price_asc" ? "selected" : ""
              }>Price: Low to high</option>
              <option value="price_desc" ${
                state.filters.sort === "price_desc" ? "selected" : ""
              }>Price: High to low</option>
              <option value="newest" ${
                state.filters.sort === "newest" ? "selected" : ""
              }>Sort: Newest</option>
            </select>
          </div>
        </div>

        <div class="catalog-meta">
          <span>Showing ${products.length} ${products.length === 1 ? "object" : "objects"}</span>
          <span>Free shipping over $120</span>
        </div>

        ${
          products.length === 0
            ? `
          <div class="empty-state">
            <h2>No matching objects</h2>
            <p>Try clearing your search term or switching to another category.</p>
            <button type="button" class="btn btn-secondary" data-action="reset-filters">Reset filters</button>
          </div>
        `
            : `<div class="product-grid">${products.map(renderProductCard).join("")}</div>`
        }
      </div>
    </section>
  `;

  const searchInput = document.getElementById("catalog-search");
  const sortSelect = document.getElementById("catalog-sort");

  let searchTimer = null;
  searchInput?.addEventListener("input", (e) => {
    state.filters.q = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      renderCatalogView();
    }, 180);
  });

  sortSelect?.addEventListener("change", (e) => {
    state.filters.sort = e.target.value;
    renderCatalogView();
  });
}

async function renderProductDetailView(slug) {
  try {
    const { product, related } = await api.getProduct(slug);
    state.allProductsById.set(product.id, product);
    let selectedQty = 1;

    const specsRows = Object.entries(product.specs || {})
      .map(
        ([key, val]) => `
        <tr>
          <th>${escapeHtml(key)}</th>
          <td>${escapeHtml(val)}</td>
        </tr>
      `
      )
      .join("");

    els.main.innerHTML = `
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="/" data-nav="/">Catalog</a>
          <span aria-hidden="true">/</span>
          <a href="/" data-nav="/" data-jump-category="${escapeHtml(
            product.category.slug
          )}">${escapeHtml(product.category.name)}</a>
          <span aria-hidden="true">/</span>
          <span>${escapeHtml(product.name)}</span>
        </nav>

        <div class="detail-grid">
          <div class="detail-stage">
            <img src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.name)}" />
          </div>

          <div class="detail-info">
            <h1>${escapeHtml(product.name)}</h1>
            <div class="detail-meta">
              <span class="mono">${escapeHtml(product.sku)}</span>
              <span>${
                product.stockQty > 0
                  ? `${product.stockQty} in stock`
                  : "Currently out of stock"
              }</span>
            </div>
            <div class="detail-price">${formatMoney(product.priceCents)}</div>
            <p class="detail-description">${escapeHtml(product.description)}</p>

            <div class="purchase-row">
              <div class="qty-stepper" aria-label="Select quantity">
                <button type="button" id="detail-dec" aria-label="Decrease quantity">&minus;</button>
                <span id="detail-qty">1</span>
                <button type="button" id="detail-inc" aria-label="Increase quantity">+</button>
              </div>
              <button
                type="button"
                id="detail-add-btn"
                class="btn btn-primary"
                style="flex:1;height:42px;"
                ${product.stockQty === 0 ? "disabled" : ""}
              >
                ${product.stockQty === 0 ? "Out of stock" : "Add to bag"}
              </button>
            </div>
            <p class="shipping-note">
              Ships within 1 business day. Free standard shipping on orders over $120.
            </p>

            <table class="specs-table" aria-label="Product specifications">
              <tbody>${specsRows}</tbody>
            </table>
          </div>
        </div>

        ${
          related.length > 0
            ? `
          <section class="related-section">
            <h2>Also in the studio</h2>
            <div class="related-grid">
              ${related.map(renderProductCard).join("")}
            </div>
          </section>
        `
            : ""
        }
      </div>
    `;

    const qtyEl = document.getElementById("detail-qty");
    document.getElementById("detail-dec")?.addEventListener("click", () => {
      if (selectedQty > 1) {
        selectedQty -= 1;
        qtyEl.textContent = String(selectedQty);
      }
    });
    document.getElementById("detail-inc")?.addEventListener("click", () => {
      if (selectedQty < product.stockQty) {
        selectedQty += 1;
        qtyEl.textContent = String(selectedQty);
      }
    });
    document.getElementById("detail-add-btn")?.addEventListener("click", () => {
      addItemToBag(product.id, selectedQty);
    });
  } catch (err) {
    els.main.innerHTML = `
      <div class="container" style="padding-top:3rem;">
        <div class="empty-state">
          <h2>Object not found</h2>
          <p>${escapeHtml(err.message)}</p>
          <a href="/" data-nav="/" class="btn btn-primary">Return to catalog</a>
        </div>
      </div>
    `;
  }
}

function renderCheckoutView() {
  const { items, summary } = state.cart;

  if (items.length === 0) {
    els.main.innerHTML = `
      <div class="container">
        <div class="page-header"><h1>Checkout</h1></div>
        <div class="empty-state">
          <h2>Your bag is empty</h2>
          <p>Add at least one object before checking out.</p>
          <a href="/" data-nav="/" class="btn btn-primary">Browse catalog</a>
        </div>
      </div>
    `;
    return;
  }

  if (!state.user) {
    els.main.innerHTML = `
      <div class="container">
        <div class="page-header">
          <h1>Checkout</h1>
          <p>Sign in or create an account to save your order history and complete checkout.</p>
        </div>
        <div class="empty-state">
          <h2>Sign in to place your order</h2>
          <p>Your ${summary.itemCount} bag ${
      summary.itemCount === 1 ? "item" : "items"
    } (${formatMoney(summary.subtotalCents)}) will transfer automatically.</p>
          <div style="display:flex;gap:0.75rem;justify-content:center;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" data-action="open-login-checkout">Sign in</button>
            <button type="button" class="btn btn-secondary" data-action="open-register-checkout">Create account</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  els.main.innerHTML = `
    <div class="container">
      <div class="page-header">
        <h1>Checkout</h1>
        <p>Signed in as ${escapeHtml(state.user.fullName)} (${escapeHtml(state.user.email)})</p>
      </div>

      <div class="checkout-grid">
        <form id="checkout-form" class="panel stack" novalidate>
          <h2>Shipping destination</h2>

          <div class="form-group">
            <label for="ship-name">Full name</label>
            <input id="ship-name" name="shippingName" type="text" required value="${escapeHtml(
              state.user.fullName
            )}" />
          </div>

          <div class="form-group">
            <label for="ship-address">Street address</label>
            <input id="ship-address" name="shippingAddress" type="text" required placeholder="412 Mercer St, Apt 4B" />
          </div>

          <div class="form-grid-2">
            <div class="form-group">
              <label for="ship-city">City</label>
              <input id="ship-city" name="shippingCity" type="text" required placeholder="Portland" />
            </div>
            <div class="form-group">
              <label for="ship-postal">Postal code</label>
              <input id="ship-postal" name="shippingPostal" type="text" required placeholder="97205" />
            </div>
          </div>

          <div class="form-group">
            <label for="ship-country">Country</label>
            <input id="ship-country" name="shippingCountry" type="text" required value="United States" />
          </div>

          <p id="checkout-error" class="form-error" role="alert" hidden></p>

          <button type="submit" id="checkout-submit" class="btn btn-primary btn-block">
            Place order · ${formatMoney(summary.totalCents)}
          </button>
        </form>

        <aside class="panel">
          <h2>Order summary</h2>
          <div style="margin-bottom:1.1rem;">
            ${items
              .map(
                (item) => `
              <div class="order-line">
                <div class="order-line-left">
                  <img class="order-thumb" src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(
                  item.name
                )}" />
                  <div>
                    <div style="font-weight:600;">${escapeHtml(item.name)}</div>
                    <div style="font-size:0.82rem;color:var(--muted);">Qty ${item.quantity}</div>
                  </div>
                </div>
                <span class="mono">${formatMoney(item.lineTotalCents)}</span>
              </div>
            `
              )
              .join("")}
          </div>

          <div class="summary-rows">
            <div class="summary-row"><span>Subtotal</span><span class="mono">${formatMoney(
              summary.subtotalCents
            )}</span></div>
            <div class="summary-row"><span>Shipping</span><span class="mono">${
              summary.shippingCents === 0 ? "Free" : formatMoney(summary.shippingCents)
            }</span></div>
            <div class="summary-row"><span>Estimated tax (8%)</span><span class="mono">${formatMoney(
              summary.taxCents
            )}</span></div>
            <div class="summary-row is-total"><span>Total</span><span class="mono">${formatMoney(
              summary.totalCents
            )}</span></div>
          </div>
        </aside>
      </div>
    </div>
  `;

  const form = document.getElementById("checkout-form");
  const errEl = document.getElementById("checkout-error");
  const submitBtn = document.getElementById("checkout-submit");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = "Processing order…";

    const fd = new FormData(form);
    const payload = Object.fromEntries(fd.entries());

    try {
      const { order } = await api.placeOrder(payload);
      await refreshCatalogCache();
      await syncCart();
      showToast(`Order ${order.orderNumber} confirmed`);
      navigate(`/orders/${order.orderNumber}`, { freshOrder: true });
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      submitBtn.disabled = false;
      submitBtn.textContent = `Place order · ${formatMoney(state.cart.summary.totalCents)}`;
    }
  });
}

function renderOrderCard(order) {
  const dateStr = new Date(order.createdAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  return `
    <article class="order-card">
      <div class="order-card-head">
        <div>
          <div class="mono" style="font-weight:600;">${escapeHtml(order.orderNumber)}</div>
          <div style="font-size:0.84rem;color:var(--muted);">Placed ${dateStr} · Ship to ${escapeHtml(
    order.shipping.name
  )}, ${escapeHtml(order.shipping.city)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:0.85rem;">
          <span class="status-badge">${escapeHtml(order.status)}</span>
          <span class="mono" style="font-weight:600;">${formatMoney(order.totalCents)}</span>
        </div>
      </div>

      <div>
        ${order.items
          .map(
            (it) => `
          <div class="order-line">
            <div class="order-line-left">
              <img class="order-thumb" src="${escapeHtml(it.productImage)}" alt="${escapeHtml(
              it.productName
            )}" />
              <div>
                <a href="/product/${escapeHtml(it.productSlug)}" data-nav="/product/${escapeHtml(
              it.productSlug
            )}" style="font-weight:600;">${escapeHtml(it.productName)}</a>
                <div style="font-size:0.82rem;color:var(--muted);">
                  ${it.quantity} × ${formatMoney(it.unitPriceCents)}
                </div>
              </div>
            </div>
            <span class="mono">${formatMoney(it.lineTotalCents)}</span>
          </div>
        `
          )
          .join("")}
      </div>
    </article>
  `;
}

async function renderOrdersView(orderNumber = null, routeState = {}) {
  if (!state.user) {
    els.main.innerHTML = `
      <div class="container">
        <div class="page-header"><h1>Orders</h1></div>
        <div class="empty-state">
          <h2>Sign in to view your orders</h2>
          <p>Order receipts and shipping details are saved to your account.</p>
          <button type="button" class="btn btn-primary" data-action="open-login-orders">Sign in</button>
        </div>
      </div>
    `;
    return;
  }

  try {
    if (orderNumber) {
      const { order } = await api.getOrder(orderNumber);
      els.main.innerHTML = `
        <div class="container">
          <div class="page-header">
            <h1>Order ${escapeHtml(order.orderNumber)}</h1>
            <p>Shipping to ${escapeHtml(order.shipping.address)}, ${escapeHtml(
        order.shipping.city
      )} ${escapeHtml(order.shipping.postal)}, ${escapeHtml(order.shipping.country)}</p>
          </div>
          ${
            routeState.freshOrder
              ? `<div class="confirmation-banner">Order confirmed. Inventory has been reserved and your receipt is saved below.</div>`
              : ""
          }
          ${renderOrderCard(order)}
          <div style="display:flex;gap:0.75rem;">
            <a href="/orders" data-nav="/orders" class="btn btn-secondary">All orders</a>
            <a href="/" data-nav="/" class="btn btn-primary">Continue shopping</a>
          </div>
        </div>
      `;
      return;
    }

    const { orders } = await api.getOrders();
    els.main.innerHTML = `
      <div class="container">
        <div class="page-header">
          <h1>Order history</h1>
          <p>${orders.length} ${orders.length === 1 ? "order" : "orders"} placed under ${escapeHtml(
      state.user.email
    )}</p>
        </div>
        ${
          orders.length === 0
            ? `
          <div class="empty-state">
            <h2>No orders yet</h2>
            <p>Completed orders will appear here with itemized receipts.</p>
            <a href="/" data-nav="/" class="btn btn-primary">Browse catalog</a>
          </div>
        `
            : orders.map(renderOrderCard).join("")
        }
      </div>
    `;
  } catch (err) {
    els.main.innerHTML = `
      <div class="container" style="padding-top:3rem;">
        <div class="empty-state">
          <h2>Could not load orders</h2>
          <p>${escapeHtml(err.message)}</p>
          <a href="/" data-nav="/" class="btn btn-primary">Return to catalog</a>
        </div>
      </div>
    `;
  }
}

async function renderRoute(routeState = {}) {
  const path = window.location.pathname;
  renderHeader();

  if (path === "/" || path === "") {
    await renderCatalogView();
  } else if (path.startsWith("/product/")) {
    const slug = decodeURIComponent(path.slice("/product/".length));
    await renderProductDetailView(slug);
  } else if (path === "/checkout") {
    renderCheckoutView();
  } else if (path === "/orders") {
    await renderOrdersView(null, routeState);
  } else if (path.startsWith("/orders/")) {
    const orderNumber = decodeURIComponent(path.slice("/orders/".length));
    await renderOrdersView(orderNumber, routeState);
  } else {
    await renderCatalogView();
  }
}

function navigate(path, routeState = {}) {
  closeCartDrawer();
  if (window.location.pathname !== path) {
    window.history.pushState(routeState, "", path);
  }
  window.scrollTo({ top: 0, behavior: "instant" });
  renderRoute(routeState);
}

document.addEventListener("click", async (e) => {
  const navLink = e.target.closest("[data-nav]");
  if (navLink && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
    e.preventDefault();
    const jumpCat = navLink.getAttribute("data-jump-category");
    if (jumpCat) state.filters.category = jumpCat;
    navigate(navLink.getAttribute("data-nav"));
    return;
  }

  const catBtn = e.target.closest("[data-category]");
  if (catBtn) {
    state.filters.category = catBtn.getAttribute("data-category");
    renderCatalogView();
    return;
  }

  const quickAdd = e.target.closest("[data-quick-add]");
  if (quickAdd) {
    const id = Number(quickAdd.getAttribute("data-quick-add"));
    addItemToBag(id, 1);
    return;
  }

  const cartInc = e.target.closest("[data-cart-inc]");
  if (cartInc) {
    const id = Number(cartInc.getAttribute("data-cart-inc"));
    const item = state.cart.items.find((i) => i.productId === id);
    if (item) updateBagQuantity(id, item.quantity + 1);
    return;
  }

  const cartDec = e.target.closest("[data-cart-dec]");
  if (cartDec) {
    const id = Number(cartDec.getAttribute("data-cart-dec"));
    const item = state.cart.items.find((i) => i.productId === id);
    if (item) updateBagQuantity(id, item.quantity - 1);
    return;
  }

  const cartRemove = e.target.closest("[data-cart-remove]");
  if (cartRemove) {
    const id = Number(cartRemove.getAttribute("data-cart-remove"));
    updateBagQuantity(id, 0);
    return;
  }

  const authTab = e.target.closest("[data-auth-tab]");
  if (authTab) {
    state.authMode = authTab.getAttribute("data-auth-tab");
    updateAuthModalMode();
    return;
  }

  const action = e.target.closest("[data-action]")?.getAttribute("data-action");
  if (action === "close-cart") closeCartDrawer();
  else if (action === "go-checkout") navigate("/checkout");
  else if (action === "reset-filters") {
    state.filters = { category: "all", q: "", sort: "featured" };
    renderCatalogView();
  } else if (action === "open-login-checkout") {
    openAuthModal("login", () => navigate("/checkout"));
  } else if (action === "open-register-checkout") {
    openAuthModal("register", () => navigate("/checkout"));
  } else if (action === "open-login-orders") {
    openAuthModal("login", () => navigate("/orders"));
  }
});

els.cartBtn.addEventListener("click", openCartDrawer);
els.cartCloseBtn.addEventListener("click", closeCartDrawer);
els.cartBackdrop.addEventListener("click", closeCartDrawer);

els.authCloseBtn.addEventListener("click", closeAuthModal);
els.authBackdrop.addEventListener("click", closeAuthModal);

els.accountBtn.addEventListener("click", async () => {
  if (!state.user) {
    openAuthModal("login");
    return;
  }
  try {
    await api.logout();
    state.user = null;
    await syncCart();
    renderHeader();
    showToast("Signed out");
    if (window.location.pathname.startsWith("/orders") || window.location.pathname === "/checkout") {
      renderRoute();
    }
  } catch (err) {
    showToast(err.message, true);
  }
});

els.authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.authError.hidden = true;
  els.authSubmitBtn.disabled = true;

  const guestCart = loadGuestCartRaw();
  const payload = {
    email: els.authEmail.value.trim(),
    password: els.authPassword.value,
    guestCart,
  };
  if (state.authMode === "register") {
    payload.fullName = els.authName.value.trim();
  }

  try {
    const res =
      state.authMode === "register"
        ? await api.register(payload)
        : await api.login(payload);

    state.user = res.user;
    clearGuestCartRaw();
    await syncCart();
    renderHeader();

    const next = state.pendingAfterAuth;
    closeAuthModal();
    els.authForm.reset();
    showToast(
      state.authMode === "register"
        ? `Welcome, ${state.user.fullName}`
        : `Signed in as ${state.user.fullName}`
    );

    if (next) next();
    else renderRoute();
  } catch (err) {
    els.authError.textContent = err.message;
    els.authError.hidden = false;
  } finally {
    els.authSubmitBtn.disabled = false;
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!els.authModal.hidden) closeAuthModal();
    else if (!els.cartDrawer.hidden) closeCartDrawer();
  }
});

window.addEventListener("popstate", (e) => {
  renderRoute(e.state || {});
});

async function refreshCatalogCache() {
  const [{ categories }, { products }] = await Promise.all([
    api.getCategories(),
    api.getProducts(),
  ]);
  state.categories = categories;
  state.allProductsById = new Map(products.map((p) => [p.id, p]));
}

async function init() {
  try {
    const [meRes] = await Promise.all([api.getMe(), refreshCatalogCache()]);
    state.user = meRes.user;
    await syncCart();
    await renderRoute();
  } catch (err) {
    els.main.innerHTML = `
      <div class="container" style="padding-top:3rem;">
        <div class="empty-state">
          <h2>Storefront unavailable</h2>
          <p>${escapeHtml(err.message)}</p>
        </div>
      </div>
    `;
  }
}

init();
