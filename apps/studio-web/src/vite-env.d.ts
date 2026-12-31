interface ImportMetaEnv {
  readonly VITE_3D_KERNEL?: string;
  readonly PROD: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
  readonly url: string;
}
