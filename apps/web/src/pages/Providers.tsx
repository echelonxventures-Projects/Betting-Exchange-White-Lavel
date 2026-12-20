import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { ProviderConfigRow } from "../api";

/**
 * Providers admin — configure ANY provider type (PAYMENT, KYC, GAME, SMS,
 * IDENTITY, or any new type) and unlimited providers within each type,
 * entirely through the UI. No schema migration, no code deploy needed for
 * config-driven providers.
 */
export function ProvidersPage() {
  const [items, setItems] = useState<ProviderConfigRow[]>([]);
  const [types, setTypes] = useState<Array<{ type: string; count: number }>>([]);
  const [adapters, setAdapters] = useState<Record<string, string[]>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  // Add/edit form state
  const [formType, setFormType] = useState("");
  const [formProvider, setFormProvider] = useState("");
  const [formConfig, setFormConfig] = useState("{}");
  const [formActive, setFormActive] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, typeRes] = await Promise.all([api.providers(), api.providerTypes()]);
      setItems(list.items);
      setTypes(typeRes.types);
      setAdapters(typeRes.registeredAdapters);
      if (!formType && typeRes.types.length > 0) setFormType(typeRes.types[0]!.type);
      else if (!formType) setFormType("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load failed");
    } finally {
      setLoading(false);
    }
  }, [formType]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveProvider() {
    setError("");
    if (!formType.trim() || !formProvider.trim()) {
      setError("Type and provider name are required.");
      return;
    }
    let config: Record<string, unknown>;
    try {
      config = JSON.parse(formConfig) as Record<string, unknown>;
    } catch {
      setError("Config must be valid JSON.");
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        await api.updateProvider(editingId, { config, isActive: formActive });
        setEditingId(null);
      } else {
        await api.configureProvider({
          type: formType.trim(),
          provider: formProvider.trim(),
          config,
          isActive: formActive,
        });
      }
      setFormProvider("");
      setFormConfig("{}");
      setFormActive(true);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  function editProvider(p: ProviderConfigRow) {
    setEditingId(p.id);
    setFormType(p.type);
    setFormProvider(p.provider);
    setFormConfig(JSON.stringify(p.config, null, 2));
    setFormActive(p.isActive);
  }

  async function toggleActive(p: ProviderConfigRow) {
    try {
      await api.updateProvider(p.id, { isActive: !p.isActive });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    }
  }

  async function remove(p: ProviderConfigRow) {
    if (!confirm(`Remove provider ${p.type}/${p.provider}?`)) return;
    try {
      await api.deleteProvider(p.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    }
  }

  if (loading) return <p className="centre">Loading providers…</p>;

  const typeOptions = Array.from(new Set([...types.map((t) => t.type), ...Object.keys(adapters)])).sort();
  const adapterNames = adapters[formType.toUpperCase()] ?? [];

  return (
    <div>
      <h1 style={{ fontSize: "1.6rem", marginBottom: "1rem" }}>Providers</h1>
      <p style={{ color: "#666", marginBottom: "1.2rem", maxWidth: "70ch" }}>
        Add unlimited provider <strong>types</strong> (categories like PAYMENT, KYC, GAME, SMS — or any new
        category you invent) and unlimited <strong>providers</strong> within each type. Config-driven providers
        work without any code change; types with a registered adapter (marked ✓) are wired in automatically.
      </p>

      {error && <p className="error">{error}</p>}

      <section style={{ marginBottom: "2rem" }}>
        <h2 style={{ fontSize: "1.2rem", marginBottom: "0.8rem" }}>
          {editingId ? `Edit provider (${formType}/${formProvider})` : "Add provider"}
        </h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.8rem", alignItems: "flex-start" }}>
          <label>
            Type
            {typeOptions.length > 0 ? (
              <select value={formType} onChange={(e) => { setFormType(e.target.value); if (!editingId) setFormProvider(""); }}>
                {typeOptions.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            ) : (
              <input value={formType} onChange={(e) => setFormType(e.target.value)} placeholder="e.g. PAYMENT" />
            )}
          </label>
          <label>
            Provider
            {adapterNames.length > 0 ? (
              <select value={formProvider} onChange={(e) => setFormProvider(e.target.value)}>
                <option value="">— select or type below —</option>
                {adapterNames.map((p) => (
                  <option key={p} value={p}>{p} ✓</option>
                ))}
              </select>
            ) : null}
            <input
              value={formProvider}
              onChange={(e) => setFormProvider(e.target.value)}
              placeholder="e.g. stripe, razorpay, or any new name"
              list="provider-name-options"
            />
            <datalist id="provider-name-options">
              {adapterNames.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </label>
          <label style={{ flex: "1 1 300px" }}>
            Config (JSON)
            <textarea
              value={formConfig}
              onChange={(e) => setFormConfig(e.target.value)}
              rows={4}
              style={{ width: "100%", fontFamily: "monospace" }}
              placeholder='{"apiKey": "...", "webhookPath": "/callbacks/x"}'
            />
          </label>
          <label>
            <input type="checkbox" checked={formActive} onChange={(e) => setFormActive(e.target.checked)} /> Active
          </label>
          <button onClick={saveProvider} disabled={saving}>
            {saving ? "Saving…" : editingId ? "Update" : "Add provider"}
          </button>
          {editingId && (
            <button
              onClick={() => {
                setEditingId(null);
                setFormProvider("");
                setFormConfig("{}");
                setFormActive(true);
              }}
            >
              Cancel
            </button>
          )}
        </div>
      </section>

      <section>
        <h2 style={{ fontSize: "1.2rem", marginBottom: "0.8rem" }}>Configured providers</h2>
        {items.length === 0 ? (
          <p style={{ color: "#888" }}>No providers configured yet.</p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Provider</th>
                <th>Adapter</th>
                <th>Active</th>
                <th>Config</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td>{p.type}</td>
                  <td>{p.provider}</td>
                  <td>{p.hasAdapter ? "✓ wired" : "config-only"}</td>
                  <td>{p.isActive ? "Yes" : "No"}</td>
                  <td>
                    <code style={{ fontSize: "0.8rem" }}>
                      {JSON.stringify(p.config).slice(0, 40)}
                      {JSON.stringify(p.config).length > 40 ? "…" : ""}
                    </code>
                  </td>
                  <td>
                    <button onClick={() => editProvider(p)}>Edit</button>{" "}
                    <button onClick={() => toggleActive(p)}>{p.isActive ? "Disable" : "Enable"}</button>{" "}
                    <button onClick={() => remove(p)}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}