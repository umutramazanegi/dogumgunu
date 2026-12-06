import React from 'react';
import { usePath } from './lib/router';
import { Landing } from './pages/Landing';
import { Login } from './pages/Login';
import { Legal } from './pages/Legal';
import { Dashboard } from './pages/Dashboard';
import { SuperAdmin } from './pages/SuperAdmin';
import { CookieBanner } from './components/CookieBanner';

export default function App() {
  const path = usePath();

  let page: React.ReactNode;
  switch (path) {
    case '/login':
      page = <Login />;
      break;
    case '/kvkk':
      page = <Legal kind="kvkk" />;
      break;
    case '/cerez-politikasi':
      page = <Legal kind="cerez-politikasi" />;
      break;
    case '/gizlilik-politikasi':
      page = <Legal kind="gizlilik-politikasi" />;
      break;
    case '/kullanim-kosullari':
      page = <Legal kind="kullanim-kosullari" />;
      break;
    case '/app':
      page = <Dashboard />;
      break;
    case '/super-admin':
      page = <SuperAdmin />;
      break;
    default:
      page = <Landing />;
  }

  return (
    <>
      {page}
      <CookieBanner />
    </>
  );
}
