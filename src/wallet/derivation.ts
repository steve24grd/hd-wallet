import { Keypair } from "@solana/web3.js";
import { generateMnemonic as bip39GenerateMnemonic, mnemonicToSeed, validateMnemonic } from "bip39";
import { derivePath } from "ed25519-hd-key";

export const DEFAULT_MASTER_DERIVATION_PATH = "m/44'/501'/0'/0'";

const DERIVATION_PATH_PATTERN = /^m(\/[0-9]+')+$/;

export type MnemonicWordCount = 12 | 24;

export type DerivedAddress = {
  path: string;
  address: string;
};

export function normalizeMnemonic(mnemonic: string): string {
  return mnemonic.trim().replace(/\s+/g, " ");
}

export function assertValidMnemonic(mnemonic: string): string {
  const normalized = normalizeMnemonic(mnemonic);
  if (!validateMnemonic(normalized)) {
    throw new Error("SOLANA_MNEMONIC is missing or is not a valid BIP39 seed phrase.");
  }
  return normalized;
}

export function generateMnemonic(words: MnemonicWordCount = 12): string {
  if (words !== 12 && words !== 24) {
    throw new Error("Mnemonic word count must be 12 or 24.");
  }

  return bip39GenerateMnemonic(words === 24 ? 256 : 128);
}

export function assertValidDerivationPath(path: string): string {
  const normalized = path.trim();
  if (!DERIVATION_PATH_PATTERN.test(normalized)) {
    throw new Error("Derivation path must use hardened numeric segments, for example m/44'/501'/0'/0'.");
  }

  return normalized;
}

export function derivationPathForAccount(accountIndex: number): string {
  if (!Number.isInteger(accountIndex) || accountIndex < 0) {
    throw new Error("Derived account index must be a non-negative integer.");
  }

  return `m/44'/501'/${accountIndex}'/0'`;
}

export async function keypairFromMnemonic(mnemonic: string, path = DEFAULT_MASTER_DERIVATION_PATH): Promise<Keypair> {
  const normalizedMnemonic = assertValidMnemonic(mnemonic);
  const normalizedPath = assertValidDerivationPath(path);
  const seed = await mnemonicToSeed(normalizedMnemonic);
  const derivedSeed = derivePath(normalizedPath, seed.toString("hex")).key;

  return Keypair.fromSeed(derivedSeed);
}

export async function deriveAddress(mnemonic: string, path = DEFAULT_MASTER_DERIVATION_PATH): Promise<DerivedAddress> {
  const keypair = await keypairFromMnemonic(mnemonic, path);

  return {
    path: assertValidDerivationPath(path),
    address: keypair.publicKey.toBase58(),
  };
}

export async function deriveAddresses(
  mnemonic: string,
  options: { count?: number; start?: number; paths?: string[] } = {},
): Promise<DerivedAddress[]> {
  const count = options.count ?? 3;
  const start = options.start ?? 0;

  if (options.paths?.length) {
    return Promise.all(options.paths.map((path) => deriveAddress(mnemonic, path)));
  }

  if (!Number.isInteger(count) || count < 1 || count > 50) {
    throw new Error("Derived address count must be an integer from 1 to 50.");
  }

  if (!Number.isInteger(start) || start < 0) {
    throw new Error("Derived address start index must be a non-negative integer.");
  }

  const paths = Array.from({ length: count }, (_, index) => derivationPathForAccount(start + index));
  return Promise.all(paths.map((path) => deriveAddress(mnemonic, path)));
}
