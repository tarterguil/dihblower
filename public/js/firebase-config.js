// ==========================================================================
// Cấu hình Firebase — THAY BẰNG THÔNG TIN PROJECT CỦA BẠN
// ==========================================================================
// Cách lấy:
//   1. Vào https://console.firebase.google.com
//   2. Chọn project (hoặc tạo mới)
//   3. Project Settings → General → Web apps → chọn / thêm app
//   4. Sao chép đối tượng config vào export dưới đây
//
// ⚠️ KHÔNG commit file này nếu nó chứa apiKey thật — dùng biến môi trường
//    trên Vercel và server-side. Tuy nhiên, Firebase Web SDK yêu cầu config
//    ở client, nên apiKey có thể public (Firebase authentication được bảo vệ
//    bằng Security Rules, không phải bằng apiKey).
//
//    Nếu muốn an toàn hơn: dùng Cloud Functions để proxy Firestore.
//

export const FIREBASE_CONFIG = {
  // 👇 THAY các giá trị dưới đây bằng config của bạn
  apiKey: 'AIzaSyCUA52tt9NDFb9nDKUc_VR0-SDVolE05Xw',
  authDomain: 'tompearlkingdom-smp-web.firebaseapp.com',
  projectId: 'tompearlkingdom-smp-web',
  storageBucket: 'tompearlkingdom-smp-web.firebasestorage.app',
  messagingSenderId: '674868444008',
  appId: '1:674868444008:web:5fe94986ac804d1cb374dd',
  measurementId: "G-LJL4T9MW7B"
};
