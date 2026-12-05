import { ReactNode } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { LoginPage } from './pages/Login';
import { TicketDetailPage } from './pages/TicketDetail';
import { TicketsPage } from './pages/Tickets';
import { UsersPage } from './pages/Users';
import type { Role } from './types';

/** Client-side guard for nicer UX. The API enforces the same rules on every request. */
function RequireAuth({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { user, loading } = useAuth();
  if (loading) return <p>Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <p className="error">You don’t have access to this page.</p>;
  return <>{children}</>;
}

export function App() {
  const { user, logout } = useAuth();
  return (
    <>
      <header>
        <Link to="/tickets" className="brand">
          ServiceDesk
        </Link>
        {user && (
          <nav>
            <Link to="/tickets">Tickets</Link>
            {user.role === 'admin' && <Link to="/users">Users</Link>}
            <span className="who">
              {user.name} ({user.role})
            </span>
            <button className="link" onClick={logout}>
              Sign out
            </button>
          </nav>
        )}
      </header>
      <main>
        <Routes>
          <Route path="/login" element={user ? <Navigate to="/tickets" replace /> : <LoginPage />} />
          <Route path="/tickets" element={<RequireAuth><TicketsPage /></RequireAuth>} />
          <Route path="/tickets/:id" element={<RequireAuth><TicketDetailPage /></RequireAuth>} />
          <Route path="/users" element={<RequireAuth roles={['admin']}><UsersPage /></RequireAuth>} />
          <Route path="*" element={<Navigate to="/tickets" replace />} />
        </Routes>
      </main>
    </>
  );
}
