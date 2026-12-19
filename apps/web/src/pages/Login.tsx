import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth";

export function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "login") {
        await login(username, password);
      } else {
        await register(username, password);
      }
      navigate("/events");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 400, margin: "4rem auto", textAlign: "center" }}>
      <h1 style={{ fontSize: "1.8rem", marginBottom: "0.5rem" }}>
        {mode === "login" ? "Log in" : "Create account"}
      </h1>
      <p style={{ color: "#888", marginBottom: "1.5rem" }}>
        {mode === "login" ? "Welcome back to the exchange" : "Join the exchange — 18+ only"}
      </p>

      <form onSubmit={handleSubmit} style={{ textAlign: "left" }}>
        <div className="form-group">
          <label>Username</label>
          <input value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={24} />
        </div>
        <div className="form-group">
          <label>Password</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} />
        </div>

        {error && <p className="error">{error}</p>}

        <button type="submit" className="btn-primary" disabled={busy} style={{ width: "100%", marginTop: "0.5rem" }}>
          {busy ? "…" : mode === "login" ? "Log in" : "Register"}
        </button>
      </form>

      <p style={{ marginTop: "1rem", color: "#888", fontSize: "0.9rem" }}>
        {mode === "login" ? (
          <>
            No account?{" "}
            <button className="btn-secondary" onClick={() => setMode("register")} style={{ padding: "0.2rem 0.6rem", fontSize: "0.85rem" }}>
              Register
            </button>
          </>
        ) : (
          <>
            Already have an account?{" "}
            <button className="btn-secondary" onClick={() => setMode("login")} style={{ padding: "0.2rem 0.6rem", fontSize: "0.85rem" }}>
              Log in
            </button>
          </>
        )}
      </p>
    </div>
  );
}