import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

/**
 * Only expose the public Supabase URL and anon/publishable key to the browser.
 * Never expose SUPABASE_SERVICE_ROLE_KEY, SUPABASE_DB_URL, or DATABASE_URL.
 */
export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, repoRoot, '');
  const localEnv = loadEnv(mode, __dirname, '');
  const merged = { ...rootEnv, ...localEnv, ...process.env };

  const supabaseUrl =
    merged.VITE_SUPABASE_URL || merged.SUPABASE_URL || '';
  const supabaseAnonKey =
    merged.VITE_SUPABASE_ANON_KEY ||
    merged.VITE_SUPABASE_PUBLISHABLE_KEY ||
    merged.SUPABASE_ANON_KEY ||
    merged.SUPABASE_PUBLISHABLE_KEY ||
    '';

  return {
    define: {
      __SUPABASE_URL__: JSON.stringify(supabaseUrl.trim()),
      __SUPABASE_ANON_KEY__: JSON.stringify(supabaseAnonKey.trim()),
    },
    server: {
      port: 5173,
      strictPort: false,
    },
    test: {
      environment: 'node',
    },
  };
});
