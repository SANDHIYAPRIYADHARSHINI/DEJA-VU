import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";

const bridge = "http://127.0.0.1:4198";
export function pairing(value: string) {
  const pasted = value.trim().replaceAll(/\s/g, "");
  const match =
    /^(?:(?:http:\/\/)?127\.0\.0\.1:4198\/?#|#)?([a-fA-F0-9]{48})$/.exec(
      pasted,
    );
  return match?.[1] ? { origin: bridge, key: match[1].toLowerCase() } : null;
}

const storageKey = "dv-discord-pair";
export function SendReport({ id, running }: { id: string; running: boolean }) {
  const [open, show] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, status] = useState("");
  const [failed, setFailed] = useState(false);
  function fail(reason: string) {
    setFailed(true);
    show(true);
    status(reason);
  }
  useEffect(() => {
    if (!message || busy || open) return;
    const timer = setTimeout(() => status(""), 6000);
    return () => clearTimeout(timer);
  }, [message, busy, open]);
  const input = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  async function send(value: string) {
    if (sending.current || running) return;
    const pair = pairing(value);
    if (!pair) {
      fail(
        "Invalid pairing code. Nothing sent. Copy the 48 characters after # from the bot window.",
      );
      return;
    }
    sending.current = true;
    setFailed(false);
    setBusy(true);
    status("Sending report…");
    try {
      const response = await fetch(pair.origin + "/" + id, {
        method: "POST",
        headers: { Authorization: "Bearer " + pair.key },
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(20000),
      });
      if (response.status === 204) {
        try {
          sessionStorage.setItem(storageKey, pair.key);
        } catch {
          /* A browser may block storage. */
        }
        show(false);
        status("Report sent to your private Discord channel.");
      } else if (response.status === 429)
        fail("Report not sent. Wait 15 seconds before trying again.");
      else if (response.status === 403) {
        fail(
          "Pairing failed. Nothing sent. Copy the latest code from the bot window.",
        );
      } else if (response.status === 409)
        fail("Report not sent. Wait for the campaign to finish.");
      else
        fail(
          "Delivery unconfirmed. Check the bot and Discord before retrying.",
        );
    } catch (error) {
      fail(
        error instanceof Error && error.name === "TimeoutError"
          ? "Bot timed out. Check Discord before retrying to avoid a duplicate."
          : "Could not reach the bot. Check Discord, then verify the bot is running and local network access is allowed.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  function click() {
    let code = "";
    try {
      code = sessionStorage.getItem(storageKey) ?? "";
    } catch {
      /* Prompt instead. */
    }
    if (!code) {
      if (!open) {
        setFailed(false);
        status("");
        show(true);
      }
      return;
    }
    void send(code);
  }
  return (
    <div className="discord-send">
      <button
        className="secondary"
        type="button"
        onClick={click}
        disabled={busy || running}
        title={
          running
            ? "Available when the campaign closes"
            : "Share this report via your paired bot"
        }
      >
        <Send size={15} />
        {busy ? "Sending…" : "Send to Discord"}
      </button>
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(input.current?.value ?? "");
          }}
        >
          <strong>Pair your Discord bot</strong>
          <p>
            Copy the 48 characters after <strong>#</strong> in the bot’s
            PowerShell window, or paste the full pairing line. Never paste your
            Discord token.
          </p>
          <input
            ref={input}
            aria-label="Dashboard pairing code"
            placeholder="48 characters or full pairing line"
            autoComplete="off"
            type="password"
            disabled={busy}
            onChange={() => {
              if (failed) {
                setFailed(false);
                status("");
              }
            }}
          />
          <div className="controls">
            <button type="submit" className="primary" disabled={busy}>
              {busy ? "Sending…" : "Pair and send"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setFailed(false);
                show(false);
                status("");
              }}
            >
              Cancel
            </button>
          </div>
          <div role={failed ? "alert" : "status"}>{message}</div>
        </form>
      )}
      {!open && !busy && <span role="status">{message}</span>}
    </div>
  );
}
