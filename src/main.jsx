import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./app/App";
import Providers from "./app/providers";
import { registerServiceWorker } from "./shared/sync/registerSw";
import "./shared/styles/tokens.css";
import "./shared/styles/global.css";

registerServiceWorker();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Providers>
      <App />
    </Providers>
  </StrictMode>,
);
