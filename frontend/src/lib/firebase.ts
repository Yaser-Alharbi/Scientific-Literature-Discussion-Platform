// frontend/src/lib/firebase.ts

// Initialize Firebase
import { initializeApp } from 'firebase/app';
import { browserPopupRedirectResolver, browserSessionPersistence, getAuth, initializeAuth } from 'firebase/auth';
import { config } from '@/lib/appConfig';

const app = initializeApp(config.firebase);

// In development a login lasts as long as its tab, so nobody is signed in from an earlier session.
// The server has no tabs, so there it always uses getAuth().
export const auth =
  process.env.NODE_ENV === 'development' && typeof window !== 'undefined'
    ? initializeAuth(app, {
        persistence: browserSessionPersistence,
        popupRedirectResolver: browserPopupRedirectResolver,
      })
    : getAuth(app);
