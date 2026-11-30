import { StrictMode, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { isLab, isPreview } from "./api";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/motion.css";
import "./styles/layout.css";
import "./styles/components.css";
import "./styles/charts.css";
import "./styles/pages.css";
import "./styles/explorer.css";
import "./styles/home.css";
import "./styles/platform.css";

// The Astronomy Shop panel and the local lab/preview panel share every component but use different APIs.
const App = lazy(() => (isLab || isPreview ? import("./lab/LabApp") : import("./App")));

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </StrictMode>,
);
