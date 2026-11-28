# Guía de Despliegue — CineShelf (Web + APK Móvil)

## 1. Despliegue de la Web en Vercel (`apps/web`)

1. Asegúrate de haber hecho `git push` de tus últimos cambios a GitHub.
2. Entra a [vercel.com](https://vercel.com), haz clic en **Add New → Project** e importa tu repositorio `CineShelf`.
3. En la configuración del proyecto:
   - **Framework Preset:** Next.js
   - **Root Directory:** `apps/web`
4. Añade las **Environment Variables** (copia los valores de `apps/web/.env.local`):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `TMDB_API_KEY`
   - `GEMINI_API_KEY`
   - *(Opcional)* `GEMINI_MODEL` (por defecto `gemini-3.5-flash-lite`)
5. Haz clic en **Deploy**.
6. Al terminar, copia tu URL pública (ej. `https://cineshelf-xxx.vercel.app`) y agrégala en **Supabase Dashboard → Authentication → URL Configuration**:
   - **Site URL:** `https://cineshelf-xxx.vercel.app`
   - **Redirect URLs:** `https://cineshelf-xxx.vercel.app/**`

---

## 2. Generar el APK de Android con EAS Build (`apps/mobile`)

1. Crea una cuenta gratuita en [expo.dev](https://expo.dev) si aún no tienes una.
2. Instala EAS CLI e inicia sesión:
   ```powershell
   npm install -g eas-cli
   eas login
   ```
3. Entra a `apps/mobile` y vincula el proyecto:
   ```powershell
   cd apps/mobile
   eas init
   ```
4. Configura las variables de entorno en EAS (necesario porque `.env` no se sube a la nube):
   ```powershell
   eas env:create --name EXPO_PUBLIC_SUPABASE_URL --value "TU_URL" --environment preview --visibility plaintext
   eas env:create --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "TU_ANON_KEY" --environment preview --visibility plaintext
   eas env:create --name EXPO_PUBLIC_TMDB_API_KEY --value "TU_TMDB_KEY" --environment preview --visibility plaintext
   eas env:create --name EXPO_PUBLIC_WEB_API_URL --value "https://tu-app.vercel.app" --environment preview --visibility plaintext
   ```
   *(También puedes cargarlas desde **expo.dev → Tu Proyecto → Environment Variables** seleccionando el entorno `preview`. `EXPO_PUBLIC_WEB_API_URL` es la URL pública de tu web en Vercel y permite usar las Recomendaciones IA de forma segura sin exponer `GEMINI_API_KEY` en el APK.)*
5. Genera el APK:
   ```powershell
   eas build -p android --profile preview
   ```
6. Al finalizar (~5–10 min en la nube de Expo), EAS te dará un enlace directo y un código QR para descargar e instalar el `.apk` en tu Android.
