// Vite's built-in env flags, which WXT's generated ImportMetaEnv leaves out.
interface ImportMetaEnv {
  /** True in `wxt` dev mode and `wxt build --mode development`; false in production builds. */
  readonly DEV: boolean;
  readonly MODE: string;
}
