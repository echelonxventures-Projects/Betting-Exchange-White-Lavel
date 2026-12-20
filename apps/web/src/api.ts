/** Minimal API client for the betting-exchange API (proxied at /api in dev). */

export interface ApiError {
  error: { code: string; message: string };
}

export interface AuthUser {
  id: string;
  tenantId: string;
  username: string;
  role: "PLAYER" | "MODERATOR" | "ADMIN";
  status: string;
  createdAt: string;
}

export interface AuthResponse {
  user: AuthUser;
  token: string;
  expiresAt: string;
}

export interface Wallet {
  id: string;
  currency: string;
  balance: string;
  lockedBalance: string;
  exposure: string;
}

export interface Transaction {
  id: string;
  type: string;
  status: string;
  amount: string;
  fee: string;
  currency: string;
  createdAt: string;
}

export interface Sport {
  id: string;
  slug: string;
  name: string;
  sortOrder: number;
}

export interface Selection {
  id: string;
  name: string;
  odds: string;
}

export interface Market {
  id: string;
  name: string;
  status: string;
  selections: Selection[];
}

export interface Event {
  id: string;
  name: string;
  homeTeam: string;
  awayTeam: string;
  startsAt: string;
  status: string;
  sport: { slug: string; name: string };
  markets: Market[];
}

export interface BookRow {
  selectionId: string;
  name: string;
  backAvailable: string;
  layAvailable: string;
}

export interface OrderBook {
  marketId: string;
  book: BookRow[];
}

export interface ExchangeOrder {
  id: string;
  marketId: string;
  marketName: string;
  selectionId: string;
  side: "BACK" | "LAY";
  odds: string;
  stake: string;
  matchedStake: string;
  unmatchedStake: string;
  liability: string;
  status: string;
  createdAt: string;
}

export interface RgLimits {
  depositLimit: string | null;
  lossLimit: string | null;
  wagerLimit: string | null;
  sessionLimitMinutes: number | null;
  realityCheckMinutes: number;
  coolOffUntil: string | null;
  selfExcludedUntil: string | null;
  selfExcludedPermanently: boolean;
}

export interface ProviderConfigRow {
  id: string;
  tenantId: string;
  type: string;
  provider: string;
  isActive: boolean;
  config: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  hasAdapter?: boolean;
}

export interface ProviderTypesResponse {
  types: Array<{ type: string; count: number }>;
  registeredAdapters: Record<string, string[]>;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = localStorage.getItem("betx_token");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(init?.headers as Record<string, string> | undefined),
  };
  // In dev the SPA runs on localhost:5173 but the API resolves tenants by Host;
  // VITE_TENANT_HOST (e.g. alpha.localhost) is forwarded so the guard sees the brand.
  const tenantHost = import.meta.env.VITE_TENANT_HOST;
  if (tenantHost) headers["X-Tenant-Host"] = tenantHost;
  const res = await fetch(`/api${path}`, { ...init, headers });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiError;
      message = body.error?.message ?? message;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  login: (username: string, password: string) =>
    request<AuthResponse>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),
  register: (username: string, password: string) =>
    request<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify({ username, password, ageConfirmed: true }),
    }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  me: () => request<AuthUser>("/auth/me"),
  wallet: () => request<{ wallets: Wallet[] }>("/wallet"),
  deposit: (amount: string) =>
    request<{ transactionId: string; balanceAfter: string }>("/wallet/deposit", {
      method: "POST",
      body: JSON.stringify({ amount }),
    }),
  withdraw: (amount: string) =>
    request<{ transactionId: string; balanceAfter: string }>("/wallet/withdraw", {
      method: "POST",
      body: JSON.stringify({ amount }),
    }),
  transactions: () => request<{ transactions: Transaction[] }>("/wallet/transactions"),
  sports: () => request<{ sports: Sport[] }>("/sports"),
  events: (sportSlug?: string) =>
    request<{ events: Event[] }>(`/events${sportSlug ? `?sport=${encodeURIComponent(sportSlug)}` : ""}`),
  orderBook: (marketId: string) => request<OrderBook>(`/markets/${marketId}/book`),
  placeOrder: (input: {
    marketId: string;
    selectionId: string;
    side: "BACK" | "LAY";
    orderType: "LIMIT" | "MARKET";
    odds: number;
    stake: string;
  }) =>
    request<{
      orderId: string;
      status: string;
      matchedStake: string;
      unmatchedStake: string;
      liability: string;
    }>("/exchange/orders", { method: "POST", body: JSON.stringify(input) }),
  cancelOrder: (orderId: string) => request<void>(`/exchange/orders/${orderId}`, { method: "DELETE" }),
  myOrders: () => request<{ orders: ExchangeOrder[] }>("/exchange/orders"),
  rgLimits: () => request<RgLimits>("/rg/limits"),
  updateRgLimits: (input: { realityCheckMinutes?: number; coolOffUntil?: string }) =>
    request<RgLimits>("/rg/limits", { method: "PUT", body: JSON.stringify(input) }),
  // ---- Providers (unlimited types & providers, configurable through UI) ----
  providerTypes: () => request<ProviderTypesResponse>("/admin/provider-types"),
  providers: (type?: string) =>
    request<{ items: ProviderConfigRow[] }>(`/admin/providers${type ? `?type=${encodeURIComponent(type)}` : ""}`),
  providerDetail: (id: string) => request<ProviderConfigRow>(`/admin/providers/${id}`),
  configureProvider: (input: { type: string; provider: string; config: Record<string, unknown>; isActive: boolean }) =>
    request<ProviderConfigRow>("/admin/providers", { method: "POST", body: JSON.stringify(input) }),
  updateProvider: (id: string, input: { config?: Record<string, unknown>; isActive?: boolean }) =>
    request<ProviderConfigRow>(`/admin/providers/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteProvider: (id: string) => request<void>(`/admin/providers/${id}`, { method: "DELETE" }),
};