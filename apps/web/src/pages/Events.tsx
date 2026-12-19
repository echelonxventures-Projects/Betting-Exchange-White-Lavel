import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Event, type Sport } from "../api";

export function EventsPage() {
  const [events, setEvents] = useState<Event[]>([]);
  const [sports, setSports] = useState<Sport[]>([]);
  const [selectedSport, setSelectedSport] = useState<string>("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.sports().then((r) => setSports(r.sports)).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setLoading(true);
    api
      .events(selectedSport || undefined)
      .then((r) => setEvents(r.events))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [selectedSport]);

  return (
    <div>
      <h1 style={{ fontSize: "1.6rem", marginBottom: "1rem" }}>Sports & Events</h1>

      {/* Sport filter */}
      <div style={{ marginBottom: "1.5rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button className={selectedSport === "" ? "btn-primary" : "btn-secondary"} onClick={() => setSelectedSport("")}>
          All
        </button>
        {sports.map((s) => (
          <button
            key={s.slug}
            className={selectedSport === s.slug ? "btn-primary" : "btn-secondary"}
            onClick={() => setSelectedSport(s.slug)}
          >
            {s.name}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}
      {loading ? (
        <p className="centre">Loading events…</p>
      ) : events.length === 0 ? (
        <p style={{ color: "#888" }}>No events found.</p>
      ) : (
        <div className="card-grid">
          {events.map((ev) => (
            <div key={ev.id} className="card">
              <h3>
                {ev.homeTeam} vs {ev.awayTeam}
              </h3>
              <div className="meta">
                <span>{ev.sport.name}</span>
                <span>{new Date(ev.startsAt).toLocaleString()}</span>
              </div>
              <div style={{ marginTop: "0.8rem" }}>
                {ev.markets.map((m) => (
                  <Link key={m.id} to={`/markets/${m.id}`} style={{ color: "#f7931a", textDecoration: "none", marginRight: "1rem" }}>
                    {m.name} →
                  </Link>
                ))}
                {ev.markets.length === 0 && <span style={{ color: "#666" }}>No open markets</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}