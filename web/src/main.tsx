import { createRoot } from "react-dom/client";
import { App } from "./App";
import { TOKEN, VAULT } from "./chain";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  VAULT && TOKEN ? <App /> : <p>Set VITE_VAULT and VITE_TOKEN (see web/.env.example) and rebuild.</p>,
);
