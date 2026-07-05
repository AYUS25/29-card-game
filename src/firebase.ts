import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  projectId: "cedar-plasma-bwrl4",
  appId: "1:574552524598:web:09e4f45470f2acb6799597",
  apiKey: "AIzaSyC5dOVwuR0x10XLIbNCcq5Ob_ZHwJZti5A",
  authDomain: "cedar-plasma-bwrl4.firebaseapp.com",
  storageBucket: "cedar-plasma-bwrl4.firebasestorage.app",
  messagingSenderId: "574552524598",
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, "ai-studio-a2fef825-f6e3-41c8-95c0-dc396306421d");
