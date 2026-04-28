import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { type EnvSource, type WalletConfig, readRequiredWalletConfig, readWalletConfig } from "./config.ts";
import {
  type DerivedAddress,
  deriveAddress,
  deriveAddresses,
  derivationPathForAccount,
  generateMnemonic,
  keypairFromMnemonic,
  type MnemonicWordCount,
} from "./derivation.ts";

export type BalanceEntry = DerivedAddress & {
  label: string;
  lamports: number;
  sol: string;
};

export type ConfigSummary = {
  network: WalletConfig["network"];
  rpcUrl: string;
  masterDerivationPath: string;
  masterAddress: string | null;
  hasMnemonic: boolean;
  defaultDerivedCount: number;
  examplePaths: string[];
};

export function createConnection(config: WalletConfig): Connection {
  return new Connection(config.rpcUrl, "confirmed");
}

export function parseSolToLamports(value: string | number): bigint {
  const raw = String(value).trim();
  if (!/^[0-9]+(\.[0-9]+)?$/.test(raw)) {
    throw new Error("SOL amount must be a positive decimal number.");
  }

  const [whole = "0", fractional = ""] = raw.split(".");
  if (fractional.length > 9) {
    throw new Error("SOL amount cannot have more than 9 decimal places.");
  }

  const wholeLamports = BigInt(whole) * BigInt(LAMPORTS_PER_SOL);
  const fractionalLamports = BigInt((fractional + "000000000").slice(0, 9));
  const lamports = wholeLamports + fractionalLamports;

  if (lamports <= 0n) {
    throw new Error("SOL amount must be greater than zero.");
  }

  return lamports;
}

export function lamportsToSolString(lamports: number | bigint): string {
  const value = BigInt(lamports);
  const whole = value / BigInt(LAMPORTS_PER_SOL);
  const fractional = value % BigInt(LAMPORTS_PER_SOL);
  const fractionalText = fractional.toString().padStart(9, "0").replace(/0+$/, "");

  return fractionalText ? `${whole}.${fractionalText}` : whole.toString();
}

export function lamportsToSafeNumber(lamports: bigint): number {
  if (lamports > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Lamport amount is too large for this demo transaction.");
  }

  return Number(lamports);
}

export function publicKeyFromAddress(address: string): PublicKey {
  try {
    return new PublicKey(address.trim());
  } catch {
    throw new Error("Target wallet must be a valid Solana address.");
  }
}

export async function getMasterKeypair(config: WalletConfig & { mnemonic: string }): Promise<Keypair> {
  return keypairFromMnemonic(config.mnemonic, config.masterDerivationPath);
}

export async function resolveSenderKeypair(
  from: string | undefined,
  config: WalletConfig & { mnemonic: string },
): Promise<Keypair> {
  const sender = from?.trim() || "master";
  if (sender === "master") {
    return getMasterKeypair(config);
  }

  const derivedMatch = /^derived:(\d+)$/.exec(sender);
  if (derivedMatch) {
    const index = Number.parseInt(derivedMatch[1]!, 10);
    return keypairFromMnemonic(config.mnemonic, derivationPathForAccount(index));
  }

  if (sender.startsWith("m/")) {
    return keypairFromMnemonic(config.mnemonic, sender);
  }

  throw new Error("Sender wallet must be master, derived:<index>, or a controlled derivation path.");
}

export async function getConfigSummary(env: EnvSource = Bun.env): Promise<ConfigSummary> {
  const config = readWalletConfig(env);
  const masterAddress = config.mnemonic
    ? (await deriveAddress(config.mnemonic, config.masterDerivationPath)).address
    : null;

  return {
    network: config.network,
    rpcUrl: config.rpcUrl,
    masterDerivationPath: config.masterDerivationPath,
    masterAddress,
    hasMnemonic: Boolean(config.mnemonic?.trim()),
    defaultDerivedCount: config.defaultDerivedCount,
    examplePaths: [0, 1, 2].map(derivationPathForAccount),
  };
}

export async function deriveFromEnv(
  options: { path?: string; count?: number; start?: number } = {},
  env: EnvSource = Bun.env,
): Promise<DerivedAddress[]> {
  const config = readRequiredWalletConfig(env);
  if (options.path) {
    return [await deriveAddress(config.mnemonic, options.path)];
  }

  return deriveAddresses(config.mnemonic, {
    count: options.count ?? config.defaultDerivedCount,
    start: options.start ?? 0,
  });
}

async function balanceFor(connection: Connection, label: string, path: string, address: string): Promise<BalanceEntry> {
  const lamports = await connection.getBalance(new PublicKey(address), "confirmed");
  return {
    label,
    path,
    address,
    lamports,
    sol: lamportsToSolString(lamports),
  };
}

export async function getBalances(
  options: { count?: number; start?: number; target?: string } = {},
  env: EnvSource = Bun.env,
): Promise<BalanceEntry[]> {
  const config = readRequiredWalletConfig(env);
  const connection = createConnection(config);
  const master = await deriveAddress(config.mnemonic, config.masterDerivationPath);
  const derived = await deriveAddresses(config.mnemonic, {
    count: options.count ?? config.defaultDerivedCount,
    start: options.start ?? 0,
  });

  const rows = await Promise.all([
    balanceFor(connection, "Master wallet", master.path, master.address),
    ...derived.map((entry, index) =>
      balanceFor(connection, `Derived ${(options.start ?? 0) + index}`, entry.path, entry.address),
    ),
  ]);

  if (options.target?.trim()) {
    const target = publicKeyFromAddress(options.target).toBase58();
    rows.push(await balanceFor(connection, "Target wallet", "external", target));
  }

  return rows;
}

export async function resolveRecipientAddress(to: string, config: WalletConfig & { mnemonic: string }): Promise<string> {
  const recipient = to.trim();
  if (recipient === "master") {
    return (await deriveAddress(config.mnemonic, config.masterDerivationPath)).address;
  }

  const derivedMatch = /^derived:(\d+)$/.exec(recipient);
  if (derivedMatch) {
    const index = Number.parseInt(derivedMatch[1]!, 10);
    return (await deriveAddress(config.mnemonic, derivationPathForAccount(index))).address;
  }

  return publicKeyFromAddress(recipient).toBase58();
}

export async function requestFaucetSol(
  options: { to: string; sol: string | number },
  env: EnvSource = Bun.env,
): Promise<{ address: string; lamports: number; sol: string; signature: string }> {
  const config = readRequiredWalletConfig(env);
  const connection = createConnection(config);
  const address = await resolveRecipientAddress(options.to, config);
  const lamports = lamportsToSafeNumber(parseSolToLamports(options.sol));
  const signature = await connection.requestAirdrop(publicKeyFromAddress(address), lamports);
  await connection.confirmTransaction(signature, "confirmed");

  return {
    address,
    lamports,
    sol: lamportsToSolString(lamports),
    signature,
  };
}

export async function transferSol(
  options: { from?: string; to: string; sol: string | number },
  env: EnvSource = Bun.env,
): Promise<{ from: string; to: string; lamports: number; sol: string; signature: string }> {
  const config = readRequiredWalletConfig(env);
  const connection = createConnection(config);
  const from = await resolveSenderKeypair(options.from, config);
  const to = publicKeyFromAddress(options.to);
  const lamports = lamportsToSafeNumber(parseSolToLamports(options.sol));
  const transaction = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: from.publicKey,
      toPubkey: to,
      lamports,
    }),
  );
  const signature = await sendAndConfirmTransaction(connection, transaction, [from], {
    commitment: "confirmed",
  });

  return {
    from: from.publicKey.toBase58(),
    to: to.toBase58(),
    lamports,
    sol: lamportsToSolString(lamports),
    signature,
  };
}

export { generateMnemonic, type MnemonicWordCount };
