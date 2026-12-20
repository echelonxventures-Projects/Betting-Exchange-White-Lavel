import axios from "axios";

const API_BASE = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000";

const api = axios.create({
  baseURL: API_BASE,
  headers: {
    "Content-Type": "application/json",
    "X-Tenant-Host": "alpha.localhost:4000", // TODO: dynamic per-tenant
  },
});

// Attach auth token if available
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("betx_token"); // TODO: use expo-secure-store
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export interface User {
  id: string;
  tenantId: string;
  username: string;
  role: string;
  status: string;
}

export interface Wallet {
  id: string;
  currency: string;
  balance: string;
  lockedBalance: string;
}

export interface Event {
  id: string;
  name: string;
  sport: string;
  startsAt: string;
  status: string;
}

export interface Market {
  id: string;
  eventId: string;
  name: string;
  type: string;
  status: string;
}

export async function login(username: string, password: string) {
  const { data } = await api.post("/auth/login", { username, password });
  return data;
}

export async function getMe() {
  const { data } = await api.get("/auth/me");
  return data;
}

export async function getWallet() {
  const { data } = await api.get("/wallet");
  return data;
}

export async function getEvents() {
  const { data } = await api.get("/sports/events");
  return data;
}

export async function getMarkets(eventId: string) {
  const { data } = await api.get(`/sports/markets`, { params: { eventId } });
  return data;
}

export default api;