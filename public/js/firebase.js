/**
 * Firebase Auth + Firestore cho Bạn Đồng Hành.
 *
 * File này xử lý đăng nhập Google/Email và đồng bộ lịch sử trò chuyện lên Firestore.
 *
 * CẤU HÌNH:
 *   1. Vào https://console.firebase.google.com → tạo project (hoặc dùng project có sẵn).
 *   2. Authentication → Sign-in method → bật Google + Email/Password.
 *   3. Firestore Database → tạo database (chọn chế độ test hoặc production).
 *   4. (Tùy chọn) Firestore → Rules → đặt:
 *      rules_version = '2';
 *      service cloud.firestore {
 *        match /databases/{database}/documents {
 *          match /users/{userId}/{document=**} {
 *            allow read, write: if request.auth != null && request.auth.uid == userId;
 *          }
 *        }
 *      }
 *   5. Project Settings → General → Web apps → copy config vào firebase-config.js
 *
 * BẢO MẬT:
 * - Chỉ đọc/ghi được document của chính user đó (dùng userId trong Firestore rules).
 * - Token được quản lý bởi Firebase SDK (ID token + refresh token tự động).
 * - Không lưu mật khẩu hay token vào code.
 * - Khi logout, dữ liệu local vẫn còn; user chọn có xoá không.
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import {
  getAuth,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  GoogleAuthProvider,
  onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  query,
  orderBy,
  limit,
  getDocs,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';

// ==========================================================================
// Cấu hình Firebase — SAO CHÉP từ Firebase Console vào file bên dưới.
// ==========================================================================
// File: public/js/firebase-config.js
// Nội dung mẫu:
//
//   export const FIREBASE_CONFIG = {
//     apiKey: "...",
//     authDomain: "...",
//     projectId: "...",
//     storageBucket: "...",
//     messagingSenderId: "...",
//     appId: "...",
//   };
//

// Firebase SDK chỉ import khi có file cấu hình hợp lệ.
let fbApp = null;
let fbAuth = null;
let fbStore = null;
let firebaseReady = false;
let initError = null;

async function initFirebase() {
  if (fbApp) return true;

  try {
    const module = await import('./firebase-config.js');
    const config = module.FIREBASE_CONFIG;
    if (!config || !config.projectId) {
      initError = 'firebase-not-configured';
      return false;
    }
    fbApp = initializeApp(config);
    fbAuth = getAuth(fbApp);
    fbStore = getFirestore(fbApp);
    firebaseReady = true;
    return true;
  } catch (e) {
    initError = e?.message?.includes('load') ? 'firebase-config-not-found' : 'firebase-init-error';
    return false;
  }
}

function isReady() { return firebaseReady; }
function getInitError() { return initError; }

// ==========================================================================
// Xác thực
// ==========================================================================

async function signInGoogle() {
  if (!firebaseReady) await initFirebase();
  if (!firebaseReady) throw new Error('Firebase chưa được cấu hình');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(fbAuth, provider);
  return result.user;
}

async function signInEmail(email, password) {
  if (!firebaseReady) await initFirebase();
  if (!firebaseReady) throw new Error('Firebase chưa được cấu hình');
  const result = await signInWithEmailAndPassword(fbAuth, email, password);
  return result.user;
}

async function signUpEmail(email, password) {
  if (!firebaseReady) await initFirebase();
  if (!firebaseReady) throw new Error('Firebase chưa được cấu hình');
  const result = await createUserWithEmailAndPassword(fbAuth, email, password);
  return result.user;
}

async function signOutUser() {
  if (!firebaseReady || !fbAuth?.currentUser) return;
  await signOut(fbAuth);
}

function onAuthChange(callback) {
  if (!firebaseReady) {
    initFirebase().then(() => {
      if (firebaseReady && fbAuth) {
        onAuthStateChanged(fbAuth, callback);
      } else {
        callback(null);
      }
    });
  } else if (fbAuth) {
    onAuthStateChanged(fbAuth, callback);
  } else {
    callback(null);
  }
}

function getCurrentUser() {
  return fbAuth?.currentUser || null;
}

// ==========================================================================
// Firestore — lưu trữ lịch sử trò chuyện
// ==========================================================================

function userDoc(userId) {
  return doc(fbStore, 'users', userId);
}

function conversationDoc(userId, conversationId) {
  return doc(fbStore, 'users', userId, 'conversations', conversationId);
}

function conversationsRef(userId) {
  return collection(fbStore, 'users', userId, 'conversations');
}

/**
 * Lưu một cuộc trò chuyện lên Firestore.
 */
async function saveConversationToFirestore(conversation) {
  const user = getCurrentUser();
  if (!user || !conversation?.id) return false;

  try {
    const data = {
      id: conversation.id,
      title: conversation.title || 'Cuộc trò chuyện',
      createdAt: conversation.createdAt || Date.now(),
      updatedAt: Date.now(),
      messages: (conversation.messages || []).slice(-200).map((msg) => ({
        id: msg.id,
        role: msg.role,
        content: msg.content.slice(0, 6000),
        createdAt: msg.createdAt || Date.now(),
        type: msg.type || null,
        emergency: msg.emergency || false,
      })),
    };
    await setDoc(conversationDoc(user.uid, conversation.id), data);
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Xoá một cuộc trò chuyện khỏi Firestore.
 */
async function deleteConversationFromFirestore(conversationId) {
  const user = getCurrentUser();
  if (!user || !conversationId) return;
  try {
    await deleteDoc(conversationDoc(user.uid, conversationId));
  } catch {
    // Lỗi không đồng bộ — bỏ qua, lần sau đồng bộ lại.
  }
}

/**
 * Xoá tất cả lịch sử trò chuyện của user khỏi Firestore.
 */
async function deleteAllConversationsFromFirestore() {
  const user = getCurrentUser();
  if (!user) return;
  try {
    const snapshot = await getDocs(conversationsRef(user.uid));
    const batch = writeBatch(fbStore);
    snapshot.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch {
    // Lỗi không đồng bộ — bỏ qua.
  }
}

/**
 * Tải lịch sử trò chuyện từ Firestore về local.
 * Trả về mảng các conversation.
 */
async function loadConversationsFromFirestore() {
  const user = getCurrentUser();
  if (!user) return [];

  try {
    const q = query(conversationsRef(user.uid), orderBy('updatedAt', 'desc'), limit(80));
    const snapshot = await getDocs(q);
    const result = [];
    snapshot.docs.forEach((d) => {
      const data = d.data();
      if (data?.id && Array.isArray(data.messages)) {
        result.push({
          id: data.id,
          title: data.title || 'Cuộc trò chuyện',
          createdAt: data.createdAt || 0,
          updatedAt: data.updatedAt || 0,
          messages: data.messages.slice(-200).map((msg) => ({
            id: msg.id,
            role: msg.role,
            content: msg.content,
            createdAt: msg.createdAt || 0,
            type: msg.type || null,
            emergency: msg.emergency || false,
            mindmap: msg.mindmap || null,
          })),
        });
      }
    });
    return result;
  } catch {
    return [];
  }
}

export const firebase = {
  initFirebase,
  isReady,
  getInitError,
  getCurrentUser,
  signInGoogle,
  signInEmail,
  signUpEmail,
  signOutUser,
  onAuthChange,
  saveConversationToFirestore,
  deleteConversationFromFirestore,
  deleteAllConversationsFromFirestore,
  loadConversationsFromFirestore,
};
