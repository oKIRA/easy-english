import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { isSupported, getAnalytics } from 'firebase/analytics';
import firebaseConfig from './firebaseConfig';

export const activeFirebaseConfig = firebaseConfig;

// Initialize Firebase
export const app = initializeApp(activeFirebaseConfig);
export const auth = getAuth(app);

// Connect to the named Firestore database provisioned for this Firebase project.
export const db = activeFirebaseConfig.firestoreDatabaseId
  ? getFirestore(app, activeFirebaseConfig.firestoreDatabaseId)
  : getFirestore(app);

export const storage = getStorage(app);

// Initialize Analytics when supported in the browser
if (typeof window !== 'undefined') {
  isSupported()
    .then((supported) => {
      if (supported && activeFirebaseConfig.measurementId) {
        getAnalytics(app);
      }
    })
    .catch(() => {});
}

// Test connection on boot
export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore connection check: client offline or database warming up.');
    }
    return false;
  }
}
