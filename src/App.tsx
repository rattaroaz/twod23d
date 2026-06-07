import { useEffect } from "react";
import { HomeScreen } from "./screens/HomeScreen";
import { useSnackbar } from "./hooks/useSnackbar";
import { installGlobalErrorLogging, log } from "./logging";
import "./styles/global.css";

function App() {
  const { show, SnackbarContainer } = useSnackbar();

  useEffect(() => {
    log.app.info("App mounted");
    return () => log.app.debug("App unmounted");
  }, []);

  useEffect(() => {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const theme = prefersDark.matches ? "dark" : "light";
      document.documentElement.dataset.theme = theme;
      log.ui.debug("Theme applied", { theme });
    };
    apply();
    prefersDark.addEventListener("change", apply);
    return () => prefersDark.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    let lastMessage = "";
    let lastAt = 0;

    installGlobalErrorLogging((msg) => {
      const now = Date.now();
      if (msg === lastMessage && now - lastAt < 2000) return;
      lastMessage = msg;
      lastAt = now;
      show(`Unexpected error: ${msg}`, "error");
    });
  }, [show]);

  return (
    <>
      <HomeScreen onMessage={show} />
      <SnackbarContainer />
    </>
  );
}

export default App;
