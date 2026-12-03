// Checks SMTP credentials directly with the mail server, without sending an email.
// Usage: node scripts/smtp-check.mjs [user] [host] [port]
// The password is typed at a hidden prompt; it is never printed, stored or logged.
import nodemailer from 'nodemailer';
import readline from 'node:readline';

const user = process.argv[2] ?? 'adnanmoeen183@gmail.com';
const host = process.argv[3] ?? 'smtp.gmail.com';
const port = Number(process.argv[4] ?? 587);

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); };
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

const raw = await askHidden(`App Password for ${user} (hidden): `);
// Same cleanup the backend applies for Gmail: no spaces, no surrounding quotes.
const pass = raw.trim().replace(/^(["'])(.*)\1$/, '$2').replace(/\s+/g, '');
console.log(`Checking ${user} on ${host}:${port} with a ${pass.length}-character password...`);

try {
  await nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } }).verify();
  console.log('ACCEPTED: Gmail accepts this password. Save exactly these 16 letters as MAIL_PASS.');
} catch (err) {
  console.log(`REJECTED: ${err.message.split('\n')[0]}`);
  console.log('Create a new App Password while signed in as this account, then run this check again.');
  process.exitCode = 1;
}
