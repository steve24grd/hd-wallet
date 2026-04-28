import { Command } from "commander";
import {
  deriveFromEnv,
  generateMnemonic,
  getBalances,
  getConfigSummary,
  requestFaucetSol,
  transferSol,
  type MnemonicWordCount,
} from "./wallet/solana.ts";

function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function integerOption(value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed)) {
    throw new Error(`Expected integer option, received "${value}".`);
  }

  return parsed;
}

const program = new Command();

program
  .name("wallet")
  .description("Bun CLI for Solana HD wallet derivation and dev/test SOL distribution")
  .showHelpAfterError()
  .configureOutput({
    outputError: (message) => console.error(message.trim()),
  });

program
  .command("config")
  .description("Show sanitized wallet configuration")
  .action(async () => {
    printJson(await getConfigSummary());
  });

program
  .command("generate-mnemonic")
  .description("Generate a new BIP39 mnemonic seed phrase")
  .option("--words <words>", "word count: 12 or 24", "12")
  .action((options: { words: string }) => {
    const words = integerOption(options.words);
    printJson({
      words,
      mnemonic: generateMnemonic(words as MnemonicWordCount),
    });
  });

program
  .command("derive")
  .description("Derive Solana addresses from SOLANA_MNEMONIC")
  .option("--path <path>", "single derivation path, for example m/44'/501'/0'/0'")
  .option("--count <count>", "number of derived addresses", "3")
  .option("--start <start>", "starting account index", "0")
  .action(async (options: { path?: string; count: string; start: string }) => {
    printJson({
      addresses: await deriveFromEnv(
        options.path
          ? { path: options.path }
          : {
              count: integerOption(options.count),
              start: integerOption(options.start),
            },
      ),
    });
  });

program
  .command("balance")
  .description("Check master, derived, and optional target wallet balances")
  .option("--count <count>", "number of derived addresses", "3")
  .option("--start <start>", "starting account index", "0")
  .option("--target <address>", "optional external target wallet address")
  .action(async (options: { count: string; start: string; target?: string }) => {
    printJson({
      balances: await getBalances({
        count: integerOption(options.count),
        start: integerOption(options.start),
        target: options.target,
      }),
    });
  });

program
  .command("faucet")
  .description("Request faucet SOL on devnet/testnet/localnet")
  .requiredOption("--to <recipient>", "master, derived:<index>, or a Solana address")
  .option("--sol <amount>", "amount of SOL", "1")
  .action(async (options: { to: string; sol: string }) => {
    printJson({
      faucet: await requestFaucetSol({ to: options.to, sol: options.sol }),
    });
  });

program
  .command("transfer")
  .description("Transfer SOL from a controlled wallet to a target wallet")
  .option("--from <sender>", "master, derived:<index>, or a controlled derivation path", "master")
  .requiredOption("--to <address>", "target Solana wallet address")
  .option("--sol <amount>", "amount of SOL", "0.1")
  .action(async (options: { from: string; to: string; sol: string }) => {
    printJson({
      transfer: await transferSol({ from: options.from, to: options.to, sol: options.sol }),
    });
  });

try {
  await program.parseAsync();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Unexpected CLI error.");
  process.exitCode = 1;
}
