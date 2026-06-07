import { useCallback, useState } from "react";
import "./Snackbar.css";

interface SnackbarMessage {
  id: number;
  text: string;
  type: "info" | "error" | "success";
}

let nextId = 0;

const AUTO_DISMISS_MS: Record<SnackbarMessage["type"], number | null> = {
  info: 5000,
  success: 5000,
  error: null,
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  }
}

export function useSnackbar() {
  const [messages, setMessages] = useState<SnackbarMessage[]>([]);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const dismiss = useCallback((id: number) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
    setCopiedId((current) => (current === id ? null : current));
  }, []);

  const show = useCallback(
    (text: string, type: "info" | "error" | "success" = "info") => {
      const id = nextId++;
      setMessages((prev) => [...prev, { id, text, type }]);

      const dismissMs = AUTO_DISMISS_MS[type];
      if (dismissMs != null) {
        setTimeout(() => {
          setMessages((prev) => prev.filter((m) => m.id !== id));
        }, dismissMs);
      }
    },
    []
  );

  const handleCopy = async (id: number, text: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 2000);
    }
  };

  const SnackbarContainer = () => (
    <div className="snackbar-container">
      {messages.map((m) => (
        <div
          key={m.id}
          className={`snackbar snackbar-${m.type}`}
          role={m.type === "error" ? "alert" : "status"}
        >
          <p className="snackbar-text" title={m.text}>
            {m.text}
          </p>
          <div className="snackbar-actions">
            <button
              type="button"
              className="snackbar-btn snackbar-copy-btn"
              title="Copy message"
              aria-label="Copy message"
              onClick={() => void handleCopy(m.id, m.text)}
            >
              {copiedId === m.id ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              className="snackbar-btn snackbar-dismiss-btn"
              title="Dismiss"
              aria-label="Dismiss message"
              onClick={() => dismiss(m.id)}
            >
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  );

  return { show, SnackbarContainer };
}
