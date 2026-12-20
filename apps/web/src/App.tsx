import { Navigate, Route, Routes, Link, useNavigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth";
import { LoginPage } from "./pages/Login";
import { EventsPage } from "./pages/Events";
import { MarketPage } from "./pages/Market";
import { WalletPage } from "./pages/Wallet";
import { RgPage } from "./pages/Rg";
import { AdminPage } from "./pages/Admin";
import { ProvidersPage } from "./pages/Providers";
import "./App.css";

function Shell() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();

  if (loading) return <div className="centre">Loading…</div>;

  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          BetX
        </Link>
        <nav>
          {user && (
            <>
              <Link to="/events">Sports</Link>
              <Link to="/wallet">Wallet</Link>
              <Link to="/rg">Responsible play</Link>
              {(user.role === "ADMIN" || user.role === "MODERATOR") && <Link to="/admin">Admin</Link>}
              {user.role === "ADMIN" && <Link to="/providers">Providers</Link>}
            </>
          )}
        </nav>
        <div className="spacer" />
        {user ? (
          <div className="userbox">
            <span className="username">
              {user.username} <em>{user.role}</em>
            </span>
            <button
              onClick={async () => {
                await logout();
                navigate("/login");
              }}
            >
              Log out
            </button>
          </div>
        ) : (
          <Link to="/login" className="login-link">
            Log in
          </Link>
        )}
      </header>

      <main>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/events" element={user ? <EventsPage /> : <Navigate to="/login" />} />
          <Route path="/markets/:marketId" element={user ? <MarketPage /> : <Navigate to="/login" />} />
          <Route path="/wallet" element={user ? <WalletPage /> : <Navigate to="/login" />} />
          <Route path="/rg" element={user ? <RgPage /> : <Navigate to="/login" />} />
          <Route
            path="/admin"
            element={user && (user.role === "ADMIN" || user.role === "MODERATOR") ? <AdminPage /> : <Navigate to="/" />}
          />
          <Route
            path="/providers"
            element={user && user.role === "ADMIN" ? <ProvidersPage /> : <Navigate to="/" />}
          />
          <Route path="*" element={<Navigate to={user ? "/events" : "/login"} />} />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}