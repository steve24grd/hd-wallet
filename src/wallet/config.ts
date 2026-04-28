import { clusterApiUrl } from "@solana/web3.js";
import { DEFAULT_MASTER_DERIVATION_PATH, assertValidDerivationPath, assertValidMnemonic } from "./derivation.ts";

export const SUPPORTED_NETWORKS = ["devnet", "testnet", "localnet"] as const;

export type SupportedNetwork = (typeof SUPPORTED_NETWORKS)[number];

export type WalletConfig = {
  network: SupportedNetwork;
  rpcUrl: string;
  mnemonic?: string;
  masterDerivationPath: string;
  defaultDerivedCount: number;
};

export type EnvSource = Record<string, string | undefined>;

export function isSupportedNetwork(value: string): value is SupportedNetwork {
  return SUPPORTED_NETWORKS.includes(value as SupportedNetwork);
}

export function resolveRpcUrl(network: SupportedNetwork, override?: string): string {
  if (override?.trim()) {
    return override.trim();
  }

  if (network === "localnet") {
    return "http://127.0.0.1:8899";
  }

  return clusterApiUrl(network);
}

export function readWalletConfig(env: EnvSource = Bun.env): WalletConfig {
  const rawNetwork = (env.SOLANA_NETWORK ?? "devnet").trim();
  if (rawNetwork === "mainnet-beta") {
    throw new Error("mainnet-beta is intentionally disabled for this dev/test wallet demo.");
  }

  if (!isSupportedNetwork(rawNetwork)) {
    throw new Error(`Unsupported SOLANA_NETWORK "${rawNetwork}". Use devnet, testnet, or localnet.`);
  }

  const rawCount = env.DEFAULT_DERIVED_COUNT ?? "3";
  const defaultDerivedCount = Number.parseInt(rawCount, 10);
  if (!Number.isInteger(defaultDerivedCount) || defaultDerivedCount < 1 || defaultDerivedCount > 50) {
    throw new Error("DEFAULT_DERIVED_COUNT must be an integer from 1 to 50.");
  }

  return {
    network: rawNetwork,
    rpcUrl: resolveRpcUrl(rawNetwork, env.SOLANA_RPC_URL),
    mnemonic: env.SOLANA_MNEMONIC,
    masterDerivationPath: assertValidDerivationPath(env.MASTER_DERIVATION_PATH ?? DEFAULT_MASTER_DERIVATION_PATH),
    defaultDerivedCount,
  };
}

export function readRequiredWalletConfig(env: EnvSource = Bun.env): WalletConfig & { mnemonic: string } {
  const config = readWalletConfig(env);
  return {
    ...config,
    mnemonic: assertValidMnemonic(config.mnemonic ?? ""),
  };
}
