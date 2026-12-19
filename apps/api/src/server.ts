import { connect } from "@betx/db";
import { buildApp } from "./app.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const db = connect(url);
const app = await buildApp({ db });

const port = Number(process.env.API_PORT ?? 4000);
const host = process.env.API_HOST ?? "0.0.0.0";
await app.listen({ port, host });
console.log(`API listening on ${host}:${port}`);