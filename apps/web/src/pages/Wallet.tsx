import { useEffect, useState } from "react";
import { api, type Wallet, type Transaction } from "../api";

export function WalletPage() {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [txs, setTxs] = useState<Transaction[]>([]);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      const [w, t] = await Promise.all([api.wallet(), api.transactions()]);
      setWallets(w.wallets);
      setTxs(t.transactions);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load wallet");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function deposit() {
    if (!amount) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await api.deposit(amount);
      setMessage(`Deposited ${amount}. New balance: ${res.balanceAfter}`);
      setAmount("");
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Deposit failed");
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (!amount) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await api.withdraw(amount);
      setMessage(`Withdrew ${amount}. New balance: ${res.balanceAfter}`);
      setAmount("");
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Withdrawal failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h1 style={{ fontSize: "1.6rem", marginBottom: "1rem" }}>Wallet</h1>

      {error && <p className="error">{error}</p>}
      {message && <p className="success">{message}</p>}

      <div className="card-grid" style={{ marginBottom: "2rem" }}>
        {wallets.map((w) => (
          <div key={w.id} className="card" style={{ cursor: "default" }}>
            <h3>{w.currency}</h3>
            <p>Balance: {Number(w.balance).toLocaleString()}</p>
            <p>Locked: {Number(w.lockedBalance).toLocaleString()}</p>
            <p>Exposure: {Number(w.exposure).toLocaleString()}</p>
          </div>
        ))}
        {wallets.length === 0 && <p style={{ color: "#888" }}>No wallets found.</p>}
      </div>

      <div style={{ background: "#1a1a2e", borderRadius: 12, padding: "1.2rem", marginBottom: "2rem" }}>
        <div className="form-group">
          <label>Amount (minor units)</label>
          <input type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 10000" />
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button className="btn-primary" onClick={deposit} disabled={busy || !amount}>
            {busy ? "…" : "Deposit"}
          </button>
          <button className="btn-secondary" onClick={withdraw} disabled={busy || !amount}>
            Withdraw
          </button>
        </div>
      </div>

      <h2 style={{ fontSize: "1.2rem", marginBottom: "0.8rem" }}>Recent transactions</h2>
      {txs.length === 0 ? (
        <p style={{ color: "#888" }}>No transactions yet.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Type</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            {txs.map((t) => (
              <tr key={t.id}>
                <td>{t.type}</td>
                <td>{Number(t.amount).toLocaleString()}</td>
                <td>{t.status}</td>
                <td>{new Date(t.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}