import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, useLocation } from 'react-router';
import '@/styles/base.css';
import { Owner } from '@/pages/Owner';
import { Profile } from '@/pages/Profile';
import { StatusPage } from '@/components/Shell';
import { isOwnerPage, paths, publicPage } from '@shared/navigation';

function App() {
  const { pathname } = useLocation();
  if (pathname === '/' || pathname === '/index.html') return <Navigate replace to={paths.flights} />;
  if (publicPage(pathname)) return <Profile />;
  return isOwnerPage(pathname) ? <Owner /> : <StatusPage variant="missing" />;
}

const container = document.getElementById('root')!;
const root = import.meta.hot ? (import.meta.hot.data.root ??= createRoot(container)) : createRoot(container);
root.render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
