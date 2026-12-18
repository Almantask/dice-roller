/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BASE_PATH?: string;
  readonly VITE_LICENSE_API_URL?: string;
  readonly VITE_LICENSE_PUBLIC_KEY?: string;
  /** 'true' to require Early Supporter unlock (prod), 'false' to unlock everything (dev). */
  readonly VITE_REQUIRE_UNLOCK?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
