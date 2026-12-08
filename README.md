# Workout

A Lyfta-style gym tracker for Android.

- **Log workouts**: sets, reps and weight, warm-up, drop and failure sets, a rest timer that alerts you, and your previous numbers next to every set.
- **Exercise library**: 880+ exercises with pictures, muscles and how-to steps, plus your own custom exercises.
- **Progress**: personal records (est. 1RM, heaviest weight, best set, most reps), charts for every exercise, weekly totals, muscles trained, and a body weight log.
- **Routines**: save your own, or start from ready-made ones (Push, Pull, Legs, Upper, Lower, Full Body, Dumbbells Only).
- **Light and dark mode**, or follow the phone's setting. Pounds or kilograms.
- **Works offline.** Sign in with email to back up to Firebase and use the same data on any phone.

---

## 1. Set up Firebase (one time, about 10 minutes)

1. Go to https://console.firebase.google.com → **Create a project** → name it `workout`. Turn Google Analytics off.
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable → Save.**
3. **Build → Firestore Database → Create database.** Pick a US location and start in **production mode**.
4. Open the **Rules** tab, replace everything with the contents of [`firestore.rules`](firestore.rules), and tap **Publish**.
5. **Project settings (gear) → General → Your apps → Web (`</>`)**. Name it `Workout` and register it. Copy the `firebaseConfig` block it shows.
6. Bake it into the app: in this GitHub repo go to **Settings → Secrets and variables → Actions → New repository secret**. Name: `FIREBASE_CONFIG_JSON`. Value: the config as JSON, for example
   `{"apiKey":"…","authDomain":"…","projectId":"…","storageBucket":"…","messagingSenderId":"…","appId":"…"}`
   Then open **Actions → Build Android app → Run workflow** to build a new APK with it.

   (Or skip the secret and paste the config inside the app: **Profile → Connect Firebase**.)

## 2. Install the app

Every push to `main` builds the app. After about 5 minutes, **Releases** has `Workout.apk`. Open it on your Android phone and allow "install unknown apps" when asked.

Each build is signed with the same key (`android/app/workout-release.jks`), so a new version installs over the old one and keeps your data.

## For developers

```
npm install
npm run dev          # browser version at http://localhost:5173
npm run sync         # build + copy into android/
cd android && ./gradlew assembleRelease
```

- `src/` is the app (vanilla JS, Firebase Auth + Firestore). Data is saved on the phone first, then synced to `users/{uid}/workouts|routines|exercises|body` with newest-wins merging.
- `public/exercises.json` and `public/ex/` are from [Free Exercise DB](https://github.com/yuhonas/free-exercise-db) (public domain, Unlicense), images resized to WebP.
- Capacitor 9, Android 8.0+ (API 26).
