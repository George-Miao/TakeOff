import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, useLocation } from 'react-router';
import '@/styles/base.css';
import { Owner } from '@/pages/Owner';
import { Profile } from '@/pages/Profile';
import { MissingPage } from '@/components/Shell';
import { isOwnerPage, paths, publicPages } from '@shared/navigation';

function App() {
  const { pathname } = useLocation();
  if (pathname === '/' || pathname === '/index.html') return <Navigate replace to={paths.flights} />;
  if (publicPages.includes(pathname)) return <Profile />;
  return isOwnerPage(pathname) ? <Owner /> : <MissingPage />;
}

const container = document.getElementById('root')!;
const root = import.meta.hot ? (import.meta.hot.data.root ??= createRoot(container)) : createRoot(container);
root.render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
