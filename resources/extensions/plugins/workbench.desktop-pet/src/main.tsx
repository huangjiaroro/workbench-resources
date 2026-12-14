import React from "react";
import { createRoot } from "react-dom/client";
import DesktopPet from "./DesktopPet";
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <DesktopPet />
  </React.StrictMode>,
);
