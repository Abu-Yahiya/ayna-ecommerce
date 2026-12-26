// Minimal SMTP client (implicit TLS on 465, STARTTLS otherwise). No dependencies.
// When SMTP is not configured, messages are printed to the server log instead.
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { config } from './config.js';

function smtpSession(socketFactory) {
  return new Promise((resolve, reject) => {
    let socket = socketFactory();
    let buffer = '';
    let waiter = null;
    const replies = [];

    const onData = (d) => {
      buffer += d.toString('utf8');
      // A complete reply ends with a line "NNN text" (space after the code).
      for (;;) {
        const lines = buffer.split('\r\n');
        const end = lines.findIndex((l, i) => i < lines.length - 1 && /^\d{3} /.test(l));
        if (end === -1) break;
        replies.push(lines.slice(0, end + 1).join('\n'));
        buffer = lines.slice(end + 1).join('\r\n');
      }
      if (waiter && replies.length) { const w = waiter; waiter = null; w(replies.shift()); }
    };
    const attach = (s) => {
      s.on('data', onData);
      s.on('error', reject);
      s.setTimeout(20000, () => { s.destroy(); reject(new Error('SMTP timeout')); });
    };
    attach(socket);

    const read = () => new Promise((r) => { if (replies.length) r(replies.shift()); else waiter = r; });
    const cmd = async (line, expect) => {
      if (line !== null) socket.write(line + '\r\n');
      const reply = await read();
      const code = Number(reply.slice(0, 3));
      if (expect && !expect.includes(code)) throw new Error(`SMTP error after "${(line || '').split(' ')[0]}": ${reply}`);
      return reply;
    };
    const upgrade = () => new Promise((r, j) => {
      socket.removeAllListeners('data');
      const secure = tls.connect({ socket, servername: config.smtp.host }, () => r());
      secure.on('error', j);
      socket = secure;
      attach(socket);
    });
    resolve({ cmd, upgrade, end: () => socket.end() });
  });
}

export async function sendMail({ to, subject, text }) {
  if (!config.smtp.enabled) {
    console.log(`\n[mail] SMTP not configured. Would send to ${to}:\nSubject: ${subject}\n${text}\n`);
    return { logged: true };
  }
  const { host, port, user, pass, from } = config.smtp;
  const implicit = port === 465;
  const s = await smtpSession(() => (implicit ? tls.connect({ host, port, servername: host }) : net.connect({ host, port })));
  try {
    await s.cmd(null, [220]);
    await s.cmd(`EHLO ${new URL(config.baseUrl).hostname}`, [250]);
    if (!implicit) {
      await s.cmd('STARTTLS', [220]);
      await s.upgrade();
      await s.cmd(`EHLO ${new URL(config.baseUrl).hostname}`, [250]);
    }
    await s.cmd('AUTH LOGIN', [334]);
    await s.cmd(Buffer.from(user).toString('base64'), [334]);
    await s.cmd(Buffer.from(pass).toString('base64'), [235]);
    const fromAddr = from.match(/<([^>]+)>/)?.[1] || from;
    await s.cmd(`MAIL FROM:<${fromAddr}>`, [250]);
    await s.cmd(`RCPT TO:<${to}>`, [250, 251]);
    await s.cmd('DATA', [354]);
    const headers = [
      `From: ${from}`,
      `To: ${to}`,
      `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@${host}>`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
    ].join('\r\n');
    const body = Buffer.from(text).toString('base64').replace(/(.{76})/g, '$1\r\n');
    await s.cmd(`${headers}\r\n\r\n${body}\r\n.`, [250]);
    await s.cmd('QUIT', [221]).catch(() => {});
    return { sent: true };
  } finally {
    s.end();
  }
}
