import bcrypt from 'bcryptjs';
if (!process.stdin.isTTY) {
  console.error('Run this script in a terminal so the password can be entered without echo.');
  process.exit(1);
}
process.stdout.write('New admin password (input hidden): ');
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
process.stdin.resume();
let password = '';
const onKey = async (key) => {
  if (key === '\u0003') { process.stdout.write('\nCancelled.\n'); process.exit(1); }
  if (key === '\r' || key === '\n') {
    process.stdin.off('data', onKey);
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdout.write('\n');
    if (password.length < 12) { console.error('Use at least 12 characters.'); process.exit(1); }
    console.log(await bcrypt.hash(password, 12));
    password = '';
    return;
  }
  if (key === '\u007f' || key === '\b') password = password.slice(0, -1);
  else if (key.length === 1 && password.length < 256) password += key;
};
process.stdin.on('data', onKey);
