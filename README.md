# solana-hd-wallet

Bun-native Solana HD wallet demo with a TypeScript CLI and React dashboard.

## Setup

```bash
bun install
cp .env.example .env
```

Set `SOLANA_MNEMONIC` in `.env`. You can generate one with:

```bash
bun run wallet generate-mnemonic --words 12
```

Example `.env`:

```bash
SOLANA_NETWORK=devnet
SOLANA_MNEMONIC="abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"
MASTER_DERIVATION_PATH=m/44'/501'/0'/0'
DEFAULT_DERIVED_COUNT=3
```

`SOLANA_NETWORK` accepts `devnet`, `testnet`, or `localnet`. `mainnet-beta` is intentionally rejected for this demo.

## CLI

```bash
bun run wallet config
bun run wallet derive --path "m/44'/501'/0'/0'"
bun run wallet derive --count 3 --start 0
bun run wallet balance --count 3
bun run wallet faucet --to master --sol 1
bun run wallet faucet --to derived:1 --sol 1
bun run wallet transfer --to <TARGET_WALLET_ADDRESS> --sol 0.1
bun run wallet transfer --from derived:1 --to <TARGET_WALLET_ADDRESS> --sol 0.1
```

## React UI

```bash
bun run dev
```

Open `http://localhost:3000`.

## Docs

- [Wallet derivation and transfer signing](docs/wallet-derivation-and-transfer-signing.md)

## Checks

```bash
bun run typecheck
bun test
```

## Manual Faucet
```plain
https://faucet.solana.com/
```
