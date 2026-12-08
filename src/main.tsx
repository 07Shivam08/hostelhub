import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { Toaster } from "sonner";
import { router } from "./router";
import { startAuth } from "./lib/auth";
import { TipProvider } from "./components/ui";
import "./index.css";

startAuth();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TipProvider>
      <RouterProvider router={router} />
      <Toaster position="bottom-right" richColors closeButton toastOptions={{ style: { fontFamily: "var(--font-sans)" } }} />
    </TipProvider>
  </StrictMode>,
);
