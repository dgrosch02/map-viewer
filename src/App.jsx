import { useState } from 'react';
import AuthScreen from './AuthScreen';
import MapView from './MapView';

const STORAGE_KEY = 'sn_user';

function App() {
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const handleAuthSuccess = (authedUser) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(authedUser));
    } catch {
      /* ignore storage errors */
    }
    setUser(authedUser);
  };

  const handleSignOut = () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore storage errors */
    }
    setUser(null);
  };

  if (!user) {
    return <AuthScreen onAuthSuccess={handleAuthSuccess} />;
  }

  return <MapView user={user} onSignOut={handleSignOut} />;
}

export default App;
