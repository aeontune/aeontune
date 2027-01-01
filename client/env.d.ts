declare const __API_URL__: string;
/** Whether this is the studio inside the desktop app in `desktop/tauri/` */
declare const __DESKTOP__: boolean;
declare const __BUILD_SHA__: string;
declare const __BUILD_VERSION__: string;
declare const __PR_PREVIEW__: boolean;
declare module '*?worker&url' {
  const url: string;
  export default url;
}
