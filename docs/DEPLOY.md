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

---

## 3. Migración de Supabase Realtime (Pre-Despliegue)

Antes o justo después de desplegar, asegúrate de haber aplicado la migración aditiva `supabase/migrations/0003_realtime_publication.sql` en tu proyecto de Supabase (vía `supabase db push` o pegando su contenido en el **SQL Editor** de Supabase Dashboard) si aún no lo hiciste. Esto habilita `supabase_realtime` sobre `user_movies` y `lists` para la sincronización automática entre Web y Móvil.

---

## 4. Agente Local de Control Remoto VLC en PC (`tools/vlc-remote`)

Para usar el mando remoto, el badge **"En PC"** y el progreso de descargas desde Android en tu red local:

1. Copia `tools/vlc-remote/.env.example` a `tools/vlc-remote/.env` y configura `REMOTE_TOKEN`, `MEDIA_DIRS`, credenciales de Supabase y (opcionalmente) `QBITTORRENT_URL`.
2. Permite tráfico entrante TCP en el puerto `8765` (o el configurado en `PORT`) en el **Firewall de Windows** para redes privadas.
3. Inicia el agente en segundo plano con `tools/vlc-remote/iniciar-oculto.vbs` (puedes crear un acceso directo en `shell:startup` para que arranque automáticamente con Windows) y configura la IP local del PC, puerto `8765` y token en la pestaña **Remoto** de la app móvil.
