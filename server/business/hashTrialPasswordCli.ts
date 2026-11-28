import readline from 'readline';
import { hashTrialPassword } from './trialAuth.ts';

function promptHidden(promptText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      let data = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => {
        data += chunk;
      });
      process.stdin.on('end', () => {
        resolve(data.replace(/\r?\n$/, ''));
      });
      process.stdin.on('error', reject);
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    const originalWriteToOutput = (
      rl as unknown as { _writeToOutput?: (str: string) => void }
    )._writeToOutput;

    let muted = false;
    (rl as unknown as { _writeToOutput: (str: string) => void })._writeToOutput = (
      str: string
    ) => {
      if (muted) {
        if (str === '\r\n' || str === '\n' || str === '\r') {
          process.stdout.write('\n');
        }
        return;
      }
      if (originalWriteToOutput) {
        originalWriteToOutput.call(rl, str);
      } else {
        process.stdout.write(str);
      }
    };

    process.stdout.write(promptText);
    muted = true;
    rl.question('', (answer) => {
      muted = false;
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  if (!process.stdin.isTTY) {
    const piped = await promptHidden('');
    if (piped.length < 8) {
      console.error('Error: Trial password must be at least 8 characters long.');
      process.exit(1);
    }
    const hash = hashTrialPassword(piped);
    console.log(hash);
    return;
  }

  console.log('LedgerLikho Trial Company Password Hasher');
  console.log('Input is hidden and never saved or logged.\n');

  const first = await promptHidden('Enter trial password (min 8 chars): ');
  if (first.length < 8) {
    console.error('\nError: Trial password must be at least 8 characters long.');
    process.exit(1);
  }

  const second = await promptHidden('Confirm trial password: ');
  if (first !== second) {
    console.error('\nError: Passwords do not match.');
    process.exit(1);
  }

  const hash = hashTrialPassword(first);
  console.log('\nAdd the following server-only variable to your environment (never commit to git):');
  console.log(`TRIAL_PASSWORD_HASH=${hash}`);
}

main().catch((err) => {
  console.error('Failed to generate trial password hash:', err instanceof Error ? err.message : err);
  process.exit(1);
});
