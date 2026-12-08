import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { Toaster } from "sonner";
import { router } from "./router";
import { startAuth } from "./lib/auth";
import { TipProvider } from "./components/ui";
import "./index.css";

startAuth();

// A newer version was deployed (or the dev server rebuilt) while this tab was open: reload once to get it.
window.addEventListener("vite:preloadError", (e) => {
  if (sessionStorage.getItem("hostelhub-reloaded")) return;
  e.preventDefault();
  sessionStorage.setItem("hostelhub-reloaded", "1");
  window.location.reload();
});
// A successful start clears the guard, so a later update can reload again.
window.addEventListener("load", () => setTimeout(() => sessionStorage.removeItem("hostelhub-reloaded"), 10_000));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TipProvider>
      <RouterProvider router={router} />
      <Toaster position="bottom-right" richColors closeButton toastOptions={{ style: { fontFamily: "var(--font-sans)" } }} />
    </TipProvider>
  </StrictMode>,
);
