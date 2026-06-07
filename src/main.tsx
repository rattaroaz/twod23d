import React from "react";
import ReactDOM from "react-dom/client";
import { initLogging, exposeDebugApi, log } from "./logging";
import App from "./App";

initLogging();
exposeDebugApi();

log.app.info("Application bootstrap", {
  userAgent: navigator.userAgent,
  platform: navigator.platform,
  language: navigator.language,
  dpr: window.devicePixelRatio,
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
