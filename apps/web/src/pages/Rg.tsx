import { useEffect, useState } from "react";
import { api, type RgLimits } from "../api";

export function RgPage() {
  const [limits, setLimits] = useState<RgLimits | null>(null);
  const [realityCheck, setRealityCheck] = useState("");
  const [coolOff, setCoolOff] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .rgLimits()
      .then(setLimits)
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load RG settings"));
  }, []);

  async function updateRealityCheck() {
    const mins = Number(realityCheck);
    if (!mins || mins < 1) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const updated = await api.updateRgLimits({ realityCheckMinutes: mins });
      setLimits(updated);
      setMessage("Reality-check interval updated.");
      setRealityCheck("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  async function startCoolOff() {
    if (!coolOff) return;
    const until = new Date(coolOff);
    if (isNaN(until.getTime()) || until <= new Date()) {
      setError("Cool-off end must be a future date/time");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const updated = await api.updateRgLimits({ coolOffUntil: until.toISOString() });
      setLimits(updated);
      setMessage("Cool-off period activated. Deposits and wagers are blocked until it lapses.");
      setCoolOff("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cool-off failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 600, margin: "0 auto", textAlign: "left" }}>
      <h1 style={{ fontSize: "1.6rem", marginBottom: "0.5rem" }}>Responsible play</h1>
      <p style={{ color: "#888", marginBottom: "1.5rem" }}>
        Set limits to help you stay in control. Limits set here are enforced by the platform.
      </p>

      {error && <p className="error">{error}</p>}
      {message && <p className="success">{message}</p>}

      {limits && (
        <>
          <div className="limit-group">
            <label>Daily deposit limit</label>
            <div className={`value ${limits.depositLimit ? "status-set" : "status-unset"}`}>
              {limits.depositLimit ? Number(limits.depositLimit).toLocaleString() : "Not set"}
            </div>
          </div>
          <div className="limit-group">
            <label>Daily loss limit</label>
            <div className={`value ${limits.lossLimit ? "status-set" : "status-unset"}`}>
              {limits.lossLimit ? Number(limits.lossLimit).toLocaleString() : "Not set"}
            </div>
          </div>
          <div className="limit-group">
            <label>Wager limit</label>
            <div className={`value ${limits.wagerLimit ? "status-set" : "status-unset"}`}>
              {limits.wagerLimit ? Number(limits.wagerLimit).toLocaleString() : "Not set"}
            </div>
          </div>
          <div className="limit-group">
            <label>Reality-check interval</label>
            <div className="value">{limits.realityCheckMinutes} min</div>
          </div>
          {limits.coolOffUntil && (
            <div className="limit-group">
              <label>Cool-off until</label>
              <div className="value status-set">{new Date(limits.coolOffUntil).toLocaleString()}</div>
            </div>
          )}
          {limits.selfExcludedPermanently && (
            <div className="limit-group">
              <label>Self-exclusion</label>
              <div className="value status-set">Permanent</div>
            </div>
          )}
          {limits.selfExcludedUntil && !limits.selfExcludedPermanently && (
            <div className="limit-group">
              <label>Self-excluded until</label>
              <div className="value status-set">{new Date(limits.selfExcludedUntil).toLocaleString()}</div>
            </div>
          )}

          <hr style={{ border: "none", borderTop: "1px solid #333", margin: "1.5rem 0" }} />

          <h2 style={{ fontSize: "1.1rem", marginBottom: "0.8rem" }}>Change reality-check interval</h2>
          <div className="form-group">
            <label>Minutes (1–1440)</label>
            <input type="number" min="1" max="1440" value={realityCheck} onChange={(e) => setRealityCheck(e.target.value)} placeholder="e.g. 60" />
          </div>
          <button className="btn-primary" onClick={updateRealityCheck} disabled={busy || !realityCheck}>
            Update
          </button>

          <hr style={{ border: "none", borderTop: "1px solid #333", margin: "1.5rem 0" }} />

          <h2 style={{ fontSize: "1.1rem", marginBottom: "0.8rem" }}>Start a cool-off</h2>
          <p style={{ color: "#888", fontSize: "0.85rem", marginBottom: "0.8rem" }}>
            A cool-off blocks deposits and wagers until the chosen time.
          </p>
          <div className="form-group">
            <label>End date & time</label>
            <input type="datetime-local" value={coolOff} onChange={(e) => setCoolOff(e.target.value)} />
          </div>
          <button className="btn-danger" onClick={startCoolOff} disabled={busy || !coolOff}>
            Start cool-off
          </button>

          <hr style={{ border: "none", borderTop: "1px solid #333", margin: "1.5rem 0" }} />

          <p style={{ color: "#666", fontSize: "0.8rem" }}>
            For permanent self-exclusion or to change deposit/loss/wager limits, please contact support.
          </p>
        </>
      )}
    </div>
  );
}