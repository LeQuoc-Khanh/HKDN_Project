/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USE_MOCK?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_TARGET_BACKEND_V1_URL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
