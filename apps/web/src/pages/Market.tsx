import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, type OrderBook, type Selection, type ExchangeOrder } from "../api";

interface BetSlipState {
  selectionId: string;
  side: "BACK" | "LAY";
  odds: number;
  stake: string;
}

export function MarketPage() {
  const { marketId } = useParams<{ marketId: string }>();
  const [book, setBook] = useState<OrderBook | null>(null);
  const [myOrders, setMyOrders] = useState<ExchangeOrder[]>([]);
  const [slip, setSlip] = useState<BetSlipState | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!marketId) return;
    try {
      const [bookRes, ordersRes] = await Promise.all([api.orderBook(marketId), api.myOrders()]);
      setBook(bookRes);
      setMyOrders(ordersRes.orders);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load market");
    }
  }, [marketId]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 5000); // poll book every 5s
    return () => clearInterval(id);
  }, [refresh]);

  function openSlip(selection: Selection, side: "BACK" | "LAY") {
    setError("");
    setSlip({ selectionId: selection.id, side, odds: Number(selection.odds), stake: "" });
  }

  async function submitSlip() {
    if (!slip || !marketId || !slip.stake) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await api.placeOrder({
        marketId,
        selectionId: slip.selectionId,
        side: slip.side,
        orderType: "LIMIT",
        odds: slip.odds,
        stake: slip.stake,
      });
      setMessage(
        res.status === "MATCHED"
          ? `Order matched! ${res.matchedStake} matched.`
          : `Order placed. ${res.unmatchedStake} resting on the book.`,
      );
      setSlip(null);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Order failed");
    } finally {
      setBusy(false);
    }
  }

  async function cancelOrder(orderId: string) {
    try {
      await api.cancelOrder(orderId);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cancel failed");
    }
  }

  const marketOrders = myOrders.filter((o) => o.marketId === marketId);
  const slipSelection = book?.book.find((b) => b.selectionId === slip?.selectionId);

  return (
    <div>
      <h1 style={{ fontSize: "1.5rem", marginBottom: "1rem" }}>Order Book</h1>

      {error && <p className="error">{error}</p>}
      {message && <p className="success">{message}</p>}

      {book && (
        <table className="data-table" style={{ marginBottom: "2rem" }}>
          <thead>
            <tr>
              <th>Selection</th>
              <th>Back available</th>
              <th>Lay available</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {book.book.map((row) => {
              const sel: Selection = { id: row.selectionId, name: row.name, odds: "0" };
              return (
                <tr key={row.selectionId}>
                  <td>{row.name}</td>
                  <td>{Number(row.backAvailable).toLocaleString()}</td>
                  <td>{Number(row.layAvailable).toLocaleString()}</td>
                  <td>
                    <button className="badge back" onClick={() => openSlip(sel, "BACK")} style={{ cursor: "pointer", border: "none", marginRight: "0.4rem" }}>
                      Back
                    </button>
                    <button className="badge lay" onClick={() => openSlip(sel, "LAY")} style={{ cursor: "pointer", border: "none" }}>
                      Lay
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {/* Bet slip */}
      {slip && (
        <div style={{ background: "#1a1a2e", border: "1px solid #f7931a", borderRadius: 12, padding: "1.2rem", marginBottom: "2rem", textAlign: "left" }}>
          <h3 style={{ margin: "0 0 0.8rem" }}>
            Bet slip — {slipSelection?.name ?? "…"} <span className={`badge ${slip.side.toLowerCase()}`}>{slip.side}</span>
          </h3>
          <div className="form-group">
            <label>Odds</label>
            <input type="number" step="0.01" min="1.01" max="1000" value={slip.odds} onChange={(e) => setSlip({ ...slip, odds: Number(e.target.value) })} />
          </div>
          <div className="form-group">
            <label>Stake (minor units)</label>
            <input type="number" min="1" value={slip.stake} onChange={(e) => setSlip({ ...slip, stake: e.target.value })} placeholder="e.g. 1000" />
          </div>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button className="btn-primary" onClick={submitSlip} disabled={busy || !slip.stake}>
              {busy ? "Placing…" : "Place bet"}
            </button>
            <button className="btn-secondary" onClick={() => setSlip(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* My open orders on this market */}
      <h2 style={{ fontSize: "1.2rem", marginBottom: "0.8rem" }}>My open orders</h2>
      {marketOrders.length === 0 ? (
        <p style={{ color: "#888" }}>No open orders on this market.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Side</th>
              <th>Odds</th>
              <th>Stake</th>
              <th>Unmatched</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {marketOrders.map((o) => (
              <tr key={o.id}>
                <td>
                  <span className={`badge ${o.side.toLowerCase()}`}>{o.side}</span>
                </td>
                <td>{o.odds}</td>
                <td>{Number(o.stake).toLocaleString()}</td>
                <td>{Number(o.unmatchedStake).toLocaleString()}</td>
                <td>{o.status}</td>
                <td>
                  {o.status === "PENDING" || o.status === "PARTIAL" ? (
                    <button className="btn-danger" onClick={() => cancelOrder(o.id)} style={{ padding: "0.3rem 0.6rem", fontSize: "0.8rem" }}>
                      Cancel
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}