import {
  ArrowDownToLine,
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Network,
  RefreshCcw,
  Send,
  Wallet,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

type ConfigSummary = {
  network: "devnet" | "testnet" | "localnet";
  rpcUrl: string;
  masterDerivationPath: string;
  masterAddress: string | null;
  hasMnemonic: boolean;
  defaultDerivedCount: number;
  examplePaths: string[];
};

type DerivedAddress = {
  path: string;
  address: string;
};

type BalanceEntry = DerivedAddress & {
  label: string;
  lamports: number;
  sol: string;
};

type Activity = {
  id: string;
  tone: "success" | "error" | "info";
  label: string;
  detail: string;
};

type SenderOption = {
  value: string;
  label: string;
  address: string;
  path: string;
};

const defaultPath = "m/44'/501'/0'/0'";

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    headers: {
      "content-type": "application/json",
      ...options.headers,
    },
    ...options,
  });
  const payload = (await response.json()) as { error?: string };
  if (!response.ok) {
    throw new Error(payload.error ?? "Request failed.");
  }

  return payload as T;
}

function shortAddress(address?: string | null): string {
  if (!address) {
    return "Not configured";
  }

  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

function activityId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function App() {
  const [config, setConfig] = useState<ConfigSummary | null>(null);
  const [addresses, setAddresses] = useState<DerivedAddress[]>([]);
  const [balances, setBalances] = useState<BalanceEntry[]>([]);
  const [path, setPath] = useState(defaultPath);
  const [count, setCount] = useState("3");
  const [targetWallet, setTargetWallet] = useState("");
  const [transferSender, setTransferSender] = useState("master");
  const [transferAmount, setTransferAmount] = useState("0.1");
  const [faucetRecipient, setFaucetRecipient] = useState("master");
  const [faucetAmount, setFaucetAmount] = useState("1");
  const [generatedMnemonic, setGeneratedMnemonic] = useState("");
  const [showMnemonic, setShowMnemonic] = useState(false);
  const [busy, setBusy] = useState<string | null>("load");
  const [activities, setActivities] = useState<Activity[]>([
    {
      id: "boot",
      tone: "info",
      label: "Activity",
      detail: "Dashboard ready",
    },
  ]);

  const masterBalance = useMemo(
    () => balances.find((balance) => balance.label === "Master wallet"),
    [balances],
  );

  const transferSenderOptions = useMemo<SenderOption[]>(() => {
    const options: SenderOption[] = [];
    const seenPaths = new Set<string>();

    if (config?.masterAddress) {
      options.push({
        value: "master",
        label: "Master wallet",
        address: config.masterAddress,
        path: config.masterDerivationPath,
      });
      seenPaths.add(config.masterDerivationPath);
    }

    addresses.forEach((entry) => {
      if (!entry.address || seenPaths.has(entry.path)) {
        return;
      }

      options.push({
        value: entry.path,
        label: `Address ${options.length}`,
        address: entry.address,
        path: entry.path,
      });
      seenPaths.add(entry.path);
    });

    return options;
  }, [addresses, config?.masterAddress, config?.masterDerivationPath]);

  const selectedTransferSender = useMemo(
    () => transferSenderOptions.find((option) => option.value === transferSender) ?? transferSenderOptions[0],
    [transferSender, transferSenderOptions],
  );

  function addActivity(tone: Activity["tone"], label: string, detail: string) {
    setActivities((current) => [{ id: activityId(), tone, label, detail }, ...current].slice(0, 8));
  }

  async function run<T>(key: string, action: () => Promise<T>, success?: (value: T) => void) {
    setBusy(key);
    try {
      const value = await action();
      success?.(value);
    } catch (error) {
      addActivity("error", "Error", error instanceof Error ? error.message : "Unexpected wallet error.");
    } finally {
      setBusy(null);
    }
  }

  async function loadConfig() {
    await run(
      "load",
      async () => api<ConfigSummary>("/api/config"),
      (summary) => {
        setConfig(summary);
        setPath(summary.masterDerivationPath);
        setCount(String(summary.defaultDerivedCount));
        addActivity("success", "Config", `${summary.network} wallet metadata loaded`);
      },
    );
  }

  async function deriveByCount() {
    await run(
      "derive-count",
      async () =>
        api<{ addresses: DerivedAddress[] }>("/api/derive", {
          method: "POST",
          body: JSON.stringify({ count, start: 0 }),
        }),
      ({ addresses: next }) => {
        setAddresses(next);
        addActivity("success", "Derived addresses", `${next.length} addresses created from .env mnemonic`);
      },
    );
  }

  async function deriveSinglePath() {
    await run(
      "derive-path",
      async () =>
        api<{ addresses: DerivedAddress[] }>("/api/derive", {
          method: "POST",
          body: JSON.stringify({ path }),
        }),
      ({ addresses: next }) => {
        setAddresses(next);
        addActivity("success", "Path", next[0]?.path ?? path);
      },
    );
  }

  async function refreshBalances() {
    const query = new URLSearchParams({ count });
    if (targetWallet.trim()) {
      query.set("target", targetWallet.trim());
    }

    await run(
      "balances",
      async () => api<{ balances: BalanceEntry[] }>(`/api/balances?${query.toString()}`),
      ({ balances: next }) => {
        setBalances(next);
        addActivity("success", "Balance refresh", `${next.length} wallet rows updated`);
      },
    );
  }

  async function requestFaucet() {
    await run(
      "faucet",
      async () =>
        api<{ faucet: { address: string; sol: string; signature: string } }>("/api/faucet", {
          method: "POST",
          body: JSON.stringify({ to: faucetRecipient, sol: faucetAmount }),
        }),
      ({ faucet }) => {
        addActivity("success", "Faucet", `${faucet.sol} SOL to ${shortAddress(faucet.address)}`);
        void refreshBalances();
      },
    );
  }

  async function transfer() {
    await run(
      "transfer",
      async () =>
        api<{ transfer: { from: string; to: string; sol: string; signature: string } }>("/api/transfer", {
          method: "POST",
          body: JSON.stringify({ from: selectedTransferSender?.value ?? transferSender, to: targetWallet, sol: transferAmount }),
        }),
      ({ transfer }) => {
        addActivity("success", "Transfer", `${transfer.sol} SOL from ${shortAddress(transfer.from)} to ${shortAddress(transfer.to)}`);
        void refreshBalances();
      },
    );
  }

  async function generateNewMnemonic(words: 12 | 24) {
    await run(
      `mnemonic-${words}`,
      async () =>
        api<{ mnemonic: string; words: number }>("/api/mnemonic/generate", {
          method: "POST",
          body: JSON.stringify({ words }),
        }),
      ({ mnemonic }) => {
        setGeneratedMnemonic(mnemonic);
        setShowMnemonic(true);
        addActivity("info", "Mnemonic generated", `${words} words`);
      },
    );
  }

  async function copyText(text: string, label: string) {
    await navigator.clipboard.writeText(text);
    addActivity("info", "Copied", label);
  }

  useEffect(() => {
    void loadConfig();
  }, []);

  useEffect(() => {
    if (config?.hasMnemonic) {
      void deriveByCount();
      void refreshBalances();
    }
  }, [config?.hasMnemonic]);

  useEffect(() => {
    if (transferSenderOptions.length && !transferSenderOptions.some((option) => option.value === transferSender)) {
      setTransferSender(transferSenderOptions[0]!.value);
    }
  }, [transferSender, transferSenderOptions]);

  const hasMnemonic = Boolean(config?.hasMnemonic);
  const explorerUrl = config?.masterAddress
    ? `https://solscan.io/account/${config.masterAddress}?cluster=devnet`
    : null;
  const explorerDisplayUrl = explorerUrl ?? "https://solscan.io/account/<address>?cluster=devnet";
  const faucetUrl = "https://faucet.solana.com/";

  return (
    <main className="app-shell">
      <aside className="nav-rail" aria-label="Wallet navigation">
        <div className="brand-mark">
          <Wallet size={22} />
        </div>
        <button className="rail-button active" type="button" aria-label="Wallet">
          <KeyRound size={19} />
        </button>
        <button className="rail-button" type="button" aria-label="Network">
          <Network size={19} />
        </button>
        <button className="rail-button" type="button" aria-label="Transfer">
          <ArrowRightLeft size={19} />
        </button>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <h1>Solana HD Wallet</h1>
            <div className="meta-row">
              <span className="status-chip">{config?.network ?? "Devnet"}</span>
              <span>{config?.rpcUrl ?? "Loading RPC"}</span>
            </div>
            <div className="network-links" aria-label="Network links">
              {explorerUrl ? (
                <a className="network-link" href={explorerUrl} target="_blank" rel="noreferrer">
                  <span className="network-link-label">Explorer</span>
                  <span className="network-link-url">{explorerDisplayUrl}</span>
                </a>
              ) : (
                <span className="network-link disabled">
                  <span className="network-link-label">Explorer</span>
                  <span className="network-link-url">{explorerDisplayUrl}</span>
                </span>
              )}
              <a className="network-link" href={faucetUrl} target="_blank" rel="noreferrer">
                <span className="network-link-label">Faucet</span>
                <span className="network-link-url">{faucetUrl}</span>
              </a>
            </div>
          </div>
          <div className="topbar-actions">
            <button type="button" className="icon-button" onClick={loadConfig} aria-label="Refresh config">
              <RefreshCcw size={17} />
            </button>
            <button type="button" className="button secondary" onClick={() => void generateNewMnemonic(12)}>
              12 words
            </button>
            <button type="button" className="button secondary" onClick={() => void generateNewMnemonic(24)}>
              24 words
            </button>
          </div>
        </header>

        <section className="summary-grid">
          <div className="summary-panel">
            <span>Master wallet</span>
            <strong>{shortAddress(config?.masterAddress)}</strong>
            <code>{config?.masterDerivationPath ?? defaultPath}</code>
          </div>
          <div className="summary-panel">
            <span>Balance</span>
            <strong>{masterBalance ? `${masterBalance.sol} SOL` : "0 SOL"}</strong>
            <code>{hasMnemonic ? "Mnemonic loaded from .env" : "SOLANA_MNEMONIC missing"}</code>
          </div>
          <div className="summary-panel">
            <span>Network</span>
            <strong>{config?.network ?? "devnet"}</strong>
            <code>dev/test only</code>
          </div>
        </section>

        <section className="content-grid">
          <div className="panel large-panel">
            <div className="panel-header">
              <div>
                <h2>Derived addresses</h2>
                <p>Path</p>
              </div>
              <div className="inline-controls">
                <input
                  aria-label="Derived address count"
                  className="count-input"
                  value={count}
                  onChange={(event) => setCount(event.target.value)}
                />
                <button className="button" type="button" onClick={() => void deriveByCount()} disabled={!hasMnemonic}>
                  Derive
                </button>
                <button className="icon-button" type="button" onClick={() => void refreshBalances()} aria-label="Refresh balances">
                  <RefreshCcw size={17} />
                </button>
              </div>
            </div>

            <div className="path-row">
              <input aria-label="Derivation path" value={path} onChange={(event) => setPath(event.target.value)} />
              <button className="button secondary" type="button" onClick={() => void deriveSinglePath()} disabled={!hasMnemonic}>
                Use path
              </button>
            </div>

            <div className="address-table" role="table" aria-label="Derived address table">
              <div className="table-row table-head" role="row">
                <span>Path</span>
                <span>Address</span>
                <span>Balance</span>
                <span></span>
              </div>
              {(addresses.length ? addresses : config?.examplePaths.map((examplePath) => ({ path: examplePath, address: "" })) ?? []).map(
                (entry) => {
                  const balance = balances.find((item) => item.address === entry.address);
                  return (
                    <div className="table-row" role="row" key={`${entry.path}-${entry.address || "pending"}`}>
                      <code>{entry.path}</code>
                      <code>{entry.address || "Pending .env mnemonic"}</code>
                      <span>{balance ? `${balance.sol} SOL` : "-"}</span>
                      <button
                        type="button"
                        className="mini-button"
                        disabled={!entry.address}
                        onClick={() => void copyText(entry.address, shortAddress(entry.address))}
                        aria-label={`Copy ${entry.address}`}
                      >
                        <Copy size={14} />
                      </button>
                    </div>
                  );
                },
              )}
            </div>
          </div>

          <div className="side-stack">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2>Faucet</h2>
                  <p>Target wallet</p>
                </div>
                <ArrowDownToLine size={18} />
              </div>
              <label>
                Recipient
                <input value={faucetRecipient} onChange={(event) => setFaucetRecipient(event.target.value)} />
              </label>
              <label>
                Amount SOL
                <input value={faucetAmount} onChange={(event) => setFaucetAmount(event.target.value)} />
              </label>
              <button className="button full" type="button" onClick={() => void requestFaucet()} disabled={!hasMnemonic || busy === "faucet"}>
                {busy === "faucet" ? <Loader2 className="spin" size={16} /> : <ArrowDownToLine size={16} />}
                Faucet
              </button>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2>Transfer</h2>
                  <p>Sender and target</p>
                </div>
                <Send size={18} />
              </div>
              <label>
                From wallet
                <select value={selectedTransferSender?.value ?? ""} onChange={(event) => setTransferSender(event.target.value)}>
                  {transferSenderOptions.map((option) => (
                    <option value={option.value} key={option.value}>
                      {option.label} · {shortAddress(option.address)}
                    </option>
                  ))}
                </select>
                <code className="label-detail">{selectedTransferSender?.path ?? "No controlled wallet"}</code>
              </label>
              <label>
                Target wallet
                <input value={targetWallet} onChange={(event) => setTargetWallet(event.target.value)} />
              </label>
              <label>
                Amount SOL
                <input value={transferAmount} onChange={(event) => setTransferAmount(event.target.value)} />
              </label>
              <div className="split-actions">
                <button
                  className="button full"
                  type="button"
                  onClick={() => void transfer()}
                  disabled={!hasMnemonic || !selectedTransferSender || !targetWallet.trim() || busy === "transfer"}
                >
                  {busy === "transfer" ? <Loader2 className="spin" size={16} /> : <Send size={16} />}
                  Transfer
                </button>
                <button className="icon-button" type="button" onClick={() => void refreshBalances()} aria-label="Check target wallet balance">
                  <RefreshCcw size={17} />
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="bottom-grid">
          <div className="panel mnemonic-panel">
            <div className="panel-header">
              <div>
                <h2>Mnemonic</h2>
                <p>Generated output</p>
              </div>
              <button className="icon-button" type="button" onClick={() => setShowMnemonic((value) => !value)} aria-label="Toggle mnemonic">
                {showMnemonic ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            <textarea
              readOnly
              value={generatedMnemonic && showMnemonic ? generatedMnemonic : generatedMnemonic ? "•••• •••• •••• •••• •••• ••••" : ""}
              placeholder="Generate a mnemonic"
            />
          </div>

          <div className="panel activity-panel">
            <div className="panel-header">
              <div>
                <h2>Activity</h2>
                <p>{busy ? "Working" : "Ready"}</p>
              </div>
              {busy ? <Loader2 className="spin" size={18} /> : <CheckCircle2 size={18} />}
            </div>
            <div className="activity-list">
              {activities.map((activity) => (
                <div className={`activity ${activity.tone}`} key={activity.id}>
                  <span>{activity.label}</span>
                  <code>{activity.detail}</code>
                </div>
              ))}
            </div>
          </div>
        </section>
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
