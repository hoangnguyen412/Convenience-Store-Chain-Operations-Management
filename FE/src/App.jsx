import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { getToken, canVisit } from './utils/api';
import Login     from './pages/Login';

import POS       from './pages/POS';
import Branches  from './pages/Branches';
import Inventory from './pages/Inventory';
import Employees from './pages/Employees';
import { lazy, Suspense } from 'react';
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Reports = lazy(() => import('./pages/Reports'));

function PrivateRoute({ children }) {
  const { pathname } = useLocation();
  if (!getToken()) return <Navigate to="/" replace />;
  return canVisit(pathname) ? children : <Navigate to="/pos" replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/"          element={<Login />} />
        <Route path="/dashboard" element={<PrivateRoute><Suspense fallback={<p>Loading dashboard…</p>}><Dashboard /></Suspense></PrivateRoute>} />
        <Route path="/pos"       element={<PrivateRoute><POS /></PrivateRoute>} />
        <Route path="/branches"  element={<PrivateRoute><Branches /></PrivateRoute>} />
        <Route path="/inventory" element={<PrivateRoute><Inventory /></PrivateRoute>} />
        <Route path="/employees" element={<PrivateRoute><Employees /></PrivateRoute>} />
        <Route path="/reports"   element={<PrivateRoute><Suspense fallback={<p>Loading reports…</p>}><Reports /></Suspense></PrivateRoute>} />
      </Routes>
    </BrowserRouter>
  );
}
