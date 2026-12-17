import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import '@/styles/base.css';
import { Owner } from '@/pages/Owner';
import { Profile } from '@/pages/Profile';
import { paths, publicPages } from '@shared/navigation';

const container = document.getElementById('root')!;
const root = import.meta.hot ? (import.meta.hot.data.root ??= createRoot(container)) : createRoot(container);
root.render(
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<Navigate replace to={paths.flights} />} />
      <Route path="/index.html" element={<Navigate replace to={paths.flights} />} />
      {publicPages.map((path) => <Route key={path} path={path} element={<Profile />} />)}
      <Route path="*" element={<Owner />} />
    </Routes>
  </BrowserRouter>,
);
