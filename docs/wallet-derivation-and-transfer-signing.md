# Wallet Derivation And Transfer Signing

This document describes the wallet mechanics implemented in this repository. It is based on the current TypeScript code paths, primarily:

- `src/wallet/derivation.ts` for mnemonic validation, derivation paths, keypair creation, and address output.
- `src/wallet/solana.ts` for network connections, sender resolution, amount handling, transaction construction, and transfer submission.
- `src/wallet/config.ts` for environment-backed wallet configuration.
- `src/api.ts` and `src/cli.ts` for the HTTP and CLI entry points that call the wallet helpers.

The implementation is a dev/test HD wallet demo. It intentionally rejects `mainnet-beta` and supports only `devnet`, `testnet`, and `localnet`.

## 1. Address Derivation Mechanism

### Configuration Inputs

Derivation starts from environment-backed wallet configuration:

- `SOLANA_MNEMONIC`: BIP39 mnemonic used as the root secret.
- `MASTER_DERIVATION_PATH`: optional master path. Defaults to `m/44'/501'/0'/0'`.
- `DEFAULT_DERIVED_COUNT`: optional batch size. Defaults to `3` and must be between `1` and `50`.
- `SOLANA_NETWORK` and `SOLANA_RPC_URL`: network settings used by balance, faucet, and transfer operations.

`readRequiredWalletConfig()` validates that a mnemonic is present before derivation-dependent operations run. `readWalletConfig()` can return sanitized metadata without requiring a mnemonic, which is why `/api/config` can report whether a mnemonic exists without exposing it.

### Mnemonic Handling

The mnemonic helpers are in `src/wallet/derivation.ts`.

`normalizeMnemonic()` trims the phrase and collapses repeated whitespace into single spaces. `assertValidMnemonic()` then validates the normalized phrase with `bip39.validateMnemonic()`. Invalid or missing phrases raise:

```text
SOLANA_MNEMONIC is missing or is not a valid BIP39 seed phrase.
```

Mnemonic generation is also handled here. `generateMnemonic(12)` uses 128 bits of entropy through `bip39.generateMnemonic()`, while `generateMnemonic(24)` uses 256 bits. Other word counts are rejected.

No BIP39 passphrase is passed to `mnemonicToSeed()`. In practice, the repository derives from the mnemonic alone.

### Derivation Path Rules

The default master path is:

```text
m/44'/501'/0'/0'
```

The implementation uses `501'` as Solana's BIP44 coin type segment. The helper-generated account paths use this shape:

```text
m/44'/501'/{accountIndex}'/0'
```

For example:

```text
m/44'/501'/0'/0'
m/44'/501'/1'/0'
m/44'/501'/2'/0'
```

`derivationPathForAccount(accountIndex)` creates those paths and requires `accountIndex` to be a non-negative integer.

Path validation is intentionally simple and enforced by this pattern:

```text
^m(/[0-9]+')+$
```

That means every segment after `m` must be numeric and hardened. Unhardened paths such as `m/44'/501/0'/0'` are rejected. Paths that do not start with `m/` are rejected. The validator does not require the path to be exactly `m/44'/501'/...`; any all-hardened numeric path is accepted.

### Keypair Derivation Flow

The central derivation function is `keypairFromMnemonic(mnemonic, path)`.

Its flow is:

```text
mnemonic
  -> normalize and validate as BIP39
  -> bip39.mnemonicToSeed(normalizedMnemonic)
  -> seed buffer converted to hex
  -> ed25519-hd-key.derivePath(normalizedPath, seedHex).key
  -> @solana/web3.js Keypair.fromSeed(derivedSeed)
  -> keypair.publicKey.toBase58()
```

Important details:

- `mnemonicToSeed()` produces the BIP39 seed material from the normalized phrase.
- `derivePath()` performs hardened Ed25519 HD derivation for the requested path.
- The returned `derivedSeed` is passed directly into `Keypair.fromSeed()`.
- `Keypair.fromSeed()` derives the Ed25519 public key from that 32-byte seed and stores a 64-byte secret key internally: first 32 bytes of private seed material plus 32 bytes of public key.
- The wallet address returned by `deriveAddress()` is the base58 encoding of the Solana public key.

`deriveAddress()` never returns the mnemonic, seed, derived seed, or secret key. It returns only:

```ts
{
  path: string;
  address: string;
}
```

### Batch Derivation

`deriveAddresses()` supports two modes:

1. Explicit paths: if `paths` is provided, each path is passed to `deriveAddress()`.
2. Sequential account indexes: otherwise, it derives `count` addresses starting at `start`.

The sequential mode creates paths with `derivationPathForAccount(start + index)`. `count` must be an integer from `1` to `50`, and `start` must be a non-negative integer.

The CLI and API use this through `deriveFromEnv()`:

- A provided `path` derives exactly one address.
- Otherwise, `count` and `start` derive a range.
- If no count is provided, `DEFAULT_DERIVED_COUNT` is used.

## 2. Transfer Signing Mechanism

### Transfer Entry Points

Transfers are exposed through:

- CLI: `bun run wallet transfer --from <sender> --to <address> --sol <amount>`
- API: `POST /api/transfer` with `{ "from": "...", "to": "...", "sol": "..." }`
- UI: the dashboard posts to `/api/transfer`

All of these call `transferSol()` in `src/wallet/solana.ts`.

### Sender Resolution

`transferSol()` begins by calling `readRequiredWalletConfig()`, so transfers require a valid `SOLANA_MNEMONIC`.

The sender is resolved by `resolveSenderKeypair()`:

```text
master
  -> keypair from config.masterDerivationPath

derived:<index>
  -> keypair from m/44'/501'/{index}'/0'

m/...
  -> keypair from that explicit hardened derivation path
```

Any other sender value is rejected. This is a key safety boundary in the demo: a transfer can only be signed by a keypair derived from the configured mnemonic. The code does not accept an arbitrary external `from` address because it would not have the private key needed to sign for that address.

For the transfer feature, the recipient must be a raw Solana address. `transferSol()` calls `publicKeyFromAddress(options.to)` directly. Recipient aliases such as `master` or `derived:1` are supported by the faucet helper, but not by transfer.

### Amount Conversion

Transfer amounts are parsed by `parseSolToLamports()`:

- The input must be a positive decimal number.
- Up to 9 decimal places are allowed, matching Solana lamport precision.
- The amount is converted exactly with `BigInt`.
- Zero and negative values are rejected.

The result is passed through `lamportsToSafeNumber()`. This rejects amounts larger than `Number.MAX_SAFE_INTEGER`, because the demo constructs the `SystemProgram.transfer()` instruction with a JavaScript number-compatible lamport value.

### Transaction Construction

After sender, recipient, and amount validation, `transferSol()` constructs a legacy Solana transaction:

```ts
const transaction = new Transaction().add(
  SystemProgram.transfer({
    fromPubkey: from.publicKey,
    toPubkey: to,
    lamports,
  }),
);
```

`SystemProgram.transfer()` creates a System Program transfer instruction with:

- `fromPubkey` as a writable signer.
- `toPubkey` as a writable non-signer.
- instruction data containing the lamport amount.
- `SystemProgram.programId` as the program that will execute the transfer.

At this point, the repository has not manually signed the transaction. It has only assembled the instruction and selected the signer keypair.

### Where Signing Actually Happens

Signing is delegated to `@solana/web3.js`:

```ts
const signature = await sendAndConfirmTransaction(connection, transaction, [from], {
  commitment: "confirmed",
});
```

`sendAndConfirmTransaction()` calls `connection.sendTransaction(transaction, signers, sendOptions)`. For this legacy `Transaction`, `connection.sendTransaction()` does the following:

1. Fetches a recent blockhash and last valid block height.
2. Assigns them to the transaction.
3. Calls `transaction.sign(...signers)`.
4. Serializes the signed transaction.
5. Sends it through the RPC `sendTransaction` method.
6. Confirms it with the requested `confirmed` commitment.

Because `transferSol()` passes `[from]` as the only signer, the derived sender keypair signs the transaction. If `transaction.feePayer` has not been explicitly set, Solana web3.js uses the first signer as the fee payer. In this implementation, the sender is therefore both the transfer authority and the fee payer.

Inside web3.js, `Transaction.sign()` compiles the transaction message and signs the serialized message bytes. Its internal `_partialSign()` path calls Ed25519 signing with the signer's secret key:

```text
message.serialize()
  -> ed25519.sign(serializedMessage, signer.secretKey.slice(0, 32))
  -> attach signature to the transaction for signer.publicKey
```

The signed message commits to the transfer instruction, account metas, recent blockhash, and fee payer. If the destination, amount, sender, fee payer, or recent blockhash is changed after signing, the existing signature no longer validates for the modified transaction.

### Returned Transfer Result

After confirmation, `transferSol()` returns:

```ts
{
  from: string;
  to: string;
  lamports: number;
  sol: string;
  signature: string;
}
```

The `signature` is the Solana transaction signature returned by the RPC send path and confirmed at `confirmed` commitment.

### Practical Security Implications

This repository implements a server-side hot-wallet flow:

- The mnemonic lives in process environment as `SOLANA_MNEMONIC`.
- The server derives private signing keypairs on demand.
- The browser never receives the mnemonic or private key through the derive or transfer APIs.
- Any caller who can reach the unauthenticated transfer endpoint in an environment with `SOLANA_MNEMONIC` configured can request the server to sign a transfer from a controlled wallet.
- `mainnet-beta` is blocked in configuration, reducing accidental production use.
- There is no hardware wallet, detached signer, multisig approval, durable nonce, priority fee configuration, or explicit user authentication in the transfer path.

The result is appropriate for a dev/test wallet demo, but the signing model should not be treated as production custody without adding authentication, authorization, audit logging, rate limits, secret management, and a stronger signing policy.
