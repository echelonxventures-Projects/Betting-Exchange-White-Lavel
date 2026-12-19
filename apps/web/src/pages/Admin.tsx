import { useEffect, useState } from "react";

interface AdminUser {
  id: string;
  username: string;
  role: string;
  status: string;
  createdAt: string;
}

interface RgAdminProfile {
  userId: string;
  user: AdminUser;
  depositLimit: string | null;
  lossLimit: string | null;
  wagerLimit: string | null;
  realityCheckMinutes: number;
  coolOffUntil: string | null;
  selfExcludedUntil: string | null;
  selfExcludedPermanently: boolean;
}

export function AdminPage() {
  const [rgProfiles, setRgProfiles] = useState<RgAdminProfile[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchRg()
      .catch((e) => setError(e instanceof Error ? e.message : "Load failed"))
      .finally(() => setLoading(false));
  }, []);

  async function fetchRg() {
    const res = await fetch("/api/admin/rg/limits", {
      headers: { Authorization: `Bearer ${localStorage.getItem("betx_token")}` },
    });
    if (!res.ok) throw new Error("Failed to load RG profiles");
    const body = await res.json();
    setRgProfiles(body.profiles ?? []);
  }

  if (loading) return <p className="centre">Loading admin data…</p>;

  return (
    <div>
      <h1 style={{ fontSize: "1.6rem", marginBottom: "1rem" }}>Admin dashboard</h1>

      {error && <p className="error">{error}</p>}

      <section style={{ marginBottom: "2rem" }}>
        <h2 style={{ fontSize: "1.2rem", marginBottom: "0.8rem" }}>Responsible-gaming profiles</h2>
        {rgProfiles.length === 0 ? (
          <p style={{ color: "#888" }}>No RG profiles found.</p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Deposit limit</th>
                <th>Loss limit</th>
                <th>Wager limit</th>
                <th>Self-excluded</th>
                <th>Cool-off</th>
              </tr>
            </thead>
            <tbody>
              {rgProfiles.map((p) => (
                <tr key={p.userId}>
                  <td>{p.user.username}</td>
                  <td>{p.depositLimit ? Number(p.depositLimit).toLocaleString() : "—"}</td>
                  <td>{p.lossLimit ? Number(p.lossLimit).toLocaleString() : "—"}</td>
                  <td>{p.wagerLimit ? Number(p.wagerLimit).toLocaleString() : "—"}</td>
                  <td>{p.selfExcludedPermanently ? "Permanent" : p.selfExcludedUntil ? new Date(p.selfExcludedUntil).toLocaleDateString() : "—"}</td>
                  <td>{p.coolOffUntil ? new Date(p.coolOffUntil).toLocaleString() : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <p style={{ color: "#666", fontSize: "0.85rem" }}>
        Full admin controls (user management, event creation, market setup) are managed via the API and CLI tools.
      </p>
    </div>
  );
}