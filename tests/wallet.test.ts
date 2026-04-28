import { describe, expect, test } from "bun:test";
import { validateMnemonic } from "bip39";
import { handleApiRequest } from "../src/api.ts";
import { readWalletConfig } from "../src/wallet/config.ts";
import {
  assertValidDerivationPath,
  deriveAddress,
  deriveAddresses,
  generateMnemonic,
} from "../src/wallet/derivation.ts";
import { lamportsToSolString, parseSolToLamports, resolveSenderKeypair } from "../src/wallet/solana.ts";

const mnemonic = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

describe("mnemonics and derivation", () => {
  test("generates valid 12 and 24 word mnemonics", () => {
    const twelve = generateMnemonic(12);
    const twentyFour = generateMnemonic(24);

    expect(twelve.split(" ")).toHaveLength(12);
    expect(twentyFour.split(" ")).toHaveLength(24);
    expect(validateMnemonic(twelve)).toBe(true);
    expect(validateMnemonic(twentyFour)).toBe(true);
  });

  test("validates hardened Solana derivation paths", () => {
    expect(assertValidDerivationPath("m/44'/501'/0'/0'")).toBe("m/44'/501'/0'/0'");
    expect(() => assertValidDerivationPath("m/44'/501/0'/0'")).toThrow();
    expect(() => assertValidDerivationPath("44'/501'/0'/0'")).toThrow();
  });

  test("derives deterministic addresses from the same seed phrase and path", async () => {
    const first = await deriveAddress(mnemonic, "m/44'/501'/0'/0'");
    const second = await deriveAddress(mnemonic, "m/44'/501'/0'/0'");
    const alternate = await deriveAddress(mnemonic, "m/44'/501'/1'/0'");

    expect(first.address).toBe(second.address);
    expect(first.address).not.toBe(alternate.address);
    expect(first.path).toBe("m/44'/501'/0'/0'");
  });

  test("derives a range of example account paths", async () => {
    const addresses = await deriveAddresses(mnemonic, { count: 3, start: 0 });

    expect(addresses.map((entry) => entry.path)).toEqual([
      "m/44'/501'/0'/0'",
      "m/44'/501'/1'/0'",
      "m/44'/501'/2'/0'",
    ]);
    expect(new Set(addresses.map((entry) => entry.address)).size).toBe(3);
  });

  test("resolves controlled transfer senders", async () => {
    const config = readWalletConfig({
      SOLANA_NETWORK: "devnet",
      SOLANA_MNEMONIC: mnemonic,
      MASTER_DERIVATION_PATH: "m/44'/501'/0'/0'",
    }) as ReturnType<typeof readWalletConfig> & { mnemonic: string };

    const master = await resolveSenderKeypair("master", config);
    const derivedByIndex = await resolveSenderKeypair("derived:1", config);
    const derivedByPath = await resolveSenderKeypair("m/44'/501'/1'/0'", config);

    expect(master.publicKey.toBase58()).toBe((await deriveAddress(mnemonic, "m/44'/501'/0'/0'")).address);
    expect(derivedByIndex.publicKey.toBase58()).toBe(derivedByPath.publicKey.toBase58());
    await expect(resolveSenderKeypair("external-address", config)).rejects.toThrow("Sender wallet");
  });
});

describe("amount and config validation", () => {
  test("parses SOL amounts exactly into lamports", () => {
    expect(parseSolToLamports("1")).toBe(1_000_000_000n);
    expect(parseSolToLamports("1.25")).toBe(1_250_000_000n);
    expect(parseSolToLamports("0.000000001")).toBe(1n);
    expect(() => parseSolToLamports("0")).toThrow();
    expect(() => parseSolToLamports("0.0000000001")).toThrow();
  });

  test("formats lamports as SOL", () => {
    expect(lamportsToSolString(1)).toBe("0.000000001");
    expect(lamportsToSolString(1_250_000_000)).toBe("1.25");
    expect(lamportsToSolString(2_000_000_000)).toBe("2");
  });

  test("rejects mainnet-beta for this demo", () => {
    expect(() =>
      readWalletConfig({
        SOLANA_NETWORK: "mainnet-beta",
      }),
    ).toThrow("mainnet-beta");
  });
});

describe("api handlers", () => {
  test("generates a mnemonic without requiring .env", async () => {
    const response = await handleApiRequest(
      new Request("http://localhost/api/mnemonic/generate", {
        method: "POST",
        body: JSON.stringify({ words: 12 }),
      }),
      {},
    );
    const payload = (await response.json()) as { mnemonic: string; words: number };

    expect(response.status).toBe(200);
    expect(payload.words).toBe(12);
    expect(validateMnemonic(payload.mnemonic)).toBe(true);
  });

  test("derives addresses from injected env without returning the seed phrase", async () => {
    const response = await handleApiRequest(
      new Request("http://localhost/api/derive", {
        method: "POST",
        body: JSON.stringify({ count: 2, start: 0 }),
      }),
      {
        SOLANA_NETWORK: "devnet",
        SOLANA_MNEMONIC: mnemonic,
        DEFAULT_DERIVED_COUNT: "2",
      },
    );
    const text = await response.text();
    const payload = JSON.parse(text) as { addresses: Array<{ path: string; address: string }> };

    expect(response.status).toBe(200);
    expect(payload.addresses).toHaveLength(2);
    expect(text).not.toContain(mnemonic);
  });
});
