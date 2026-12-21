const http = require('http'), fs = require('fs'), crypto = require('crypto'), path = require('path');
const PORT = process.env.PORT || 3000;
const portal = require('./portal');
const BOT = process.env.BOT !== '0'; // BOT=0 desactiva la conexión automática
let busy = false;
const ADMIN_PASS = process.env.ADMIN_PASS || 'cambiame';
const DATA_DIR = process.pkg ? path.dirname(process.execPath) : __dirname;
const DB = path.join(DATA_DIR, 'data.json'), KF = path.join(DATA_DIR, 'secret.key');

let key;
if (fs.existsSync(KF)) key = Buffer.from(fs.readFileSync(KF, 'utf8'), 'hex');
else { key = crypto.randomBytes(32); fs.writeFileSync(KF, key.toString('hex')); }

const enc = t => {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const d = Buffer.concat([c.update(t, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), d]).toString('base64');
};
const dec = s => {
  const b = Buffer.from(s, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
};

let db = { accounts: [], payments: [] };
try { db = JSON.parse(fs.readFileSync(DB, 'utf8')); } catch {}
const save = () => fs.writeFileSync(DB, JSON.stringify(db, null, 1));

const sessions = new Set();
const isLocal = ip => {
  ip = (ip || '').replace('::ffff:', '');
  return ip === '::1' || ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || ip.startsWith('fe80');
};
const send = (res, code, obj, type = 'application/json', headers = {}) => {
  res.writeHead(code, { 'Content-Type': type, ...headers });
  res.end(type === 'application/json' ? JSON.stringify(obj) : obj);
};
const body = req => new Promise(r => {
  let s = ''; req.on('data', c => { s += c; if (s.length > 1e5) req.destroy(); });
  req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch { r({}); } });
});
const isAdmin = req => {
  const m = /sid=([a-f0-9]+)/.exec(req.headers.cookie || '');
  return !!(m && sessions.has(m[1]));
};
const used = a => a.inUse ? Math.ceil((Date.now() - a.inUse.since) / 60000) : 0;
const left = a => Math.max(0, a.minutes - used(a));
const stop = a => { if (a.inUse) { a.minutes = left(a); a.inUse = null; } };

http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress;
  if (!isLocal(ip)) return send(res, 403, 'Solo red local', 'text/plain');
  const url = req.url.split('?')[0], q = new URLSearchParams(req.url.split('?')[1] || '');
  try {
    if (req.method === 'GET' && url === '/')
      return send(res, 200, fs.readFileSync(path.join(__dirname, 'index.html')), 'text/html; charset=utf-8');

    if (url === '/api/accounts')
      return send(res, 200, db.accounts.map(a => ({
        id: a.id, email: a.email, minutes: left(a),
        inUse: !!a.inUse, mine: !!a.inUse && a.inUse.ip === ip
      })));

    if (url === '/api/use' && req.method === 'POST') {
      const { id } = await body(req), a = db.accounts.find(x => x.id === id);
      if (!a) return send(res, 404, { error: 'No existe' });
      if (a.inUse) return send(res, 409, { error: 'Cuenta en uso' });
      if (a.minutes <= 0) return send(res, 409, { error: 'Sin tiempo' });
      let logout = null;
      if (BOT) {
        if (busy || db.accounts.some(x => x.inUse)) return send(res, 409, { error: 'Hay otra cuenta conectada o conectándose.' });
        busy = true;
        try { logout = await portal.login(a.email, dec(a.pass)); }
        catch (e) { return send(res, 502, { error: 'No se pudo conectar: ' + e.message }); }
        finally { busy = false; }
      }
      a.inUse = { ip, since: Date.now(), logout }; save();
      return send(res, 200, { ok: true });
    }
    if (url === '/api/stop' && req.method === 'POST') {
      const { id } = await body(req), a = db.accounts.find(x => x.id === id);
      if (!a || !a.inUse) return send(res, 404, { error: 'No está en uso' });
      if (a.inUse.ip !== ip && !isAdmin(req)) return send(res, 403, { error: 'No es tu sesión' });
      if (BOT && a.inUse.logout) {
        try { await portal.logout(a.inUse.logout); }
        catch (e) { if (!isAdmin(req)) return send(res, 502, { error: 'No se pudo cerrar la sesión: ' + e.message + '. Reintenta.' }); }
      }
      stop(a); save();
      return send(res, 200, { ok: true });
    }

    if (url === '/api/login' && req.method === 'POST') {
      const { pass } = await body(req);
      const a = Buffer.from(String(pass || '')), b = Buffer.from(ADMIN_PASS);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return send(res, 401, { error: 'Clave incorrecta' });
      const sid = crypto.randomBytes(24).toString('hex'); sessions.add(sid);
      return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': `sid=${sid}; HttpOnly; Path=/; SameSite=Strict` });
    }
    if (url === '/api/me') return send(res, 200, { admin: isAdmin(req) });

    if (url.startsWith('/api/admin/')) {
      if (!isAdmin(req)) return send(res, 401, { error: 'Solo administradores' });
      if (url === '/api/admin/payments') return send(res, 200, db.payments.slice(-100).reverse());
      if (url === '/api/admin/probe') { try { return send(res, 200, await portal.probe()); } catch (e) { return send(res, 200, { ok: false, error: e.message }); } }
      if (url === '/api/admin/pass') {
        const a = db.accounts.find(x => x.id === q.get('id'));
        return a ? send(res, 200, { pass: dec(a.pass) }) : send(res, 404, { error: 'No existe' });
      }
      const d = await body(req);
      if (url === '/api/admin/add') {
        const email = String(d.email || '').trim(), hours = Number(d.hours) || 0;
        if (!/^\S+@nauta\.(com|co)\.cu$/i.test(email)) return send(res, 400, { error: 'Correo Nauta inválido (@nauta.com.cu o @nauta.co.cu)' });
        if (!d.pass) return send(res, 400, { error: 'Falta contraseña' });
        if (db.accounts.some(x => x.email.toLowerCase() === email.toLowerCase())) return send(res, 409, { error: 'Ya existe' });
        db.accounts.push({ id: crypto.randomBytes(6).toString('hex'), email, pass: enc(String(d.pass)), minutes: Math.round(hours * 60), inUse: null });
        save(); return send(res, 200, { ok: true });
      }
      const a = db.accounts.find(x => x.id === d.id);
      if (!a) return send(res, 404, { error: 'No existe' });
      if (url === '/api/admin/recharge') {
        const hours = Number(d.hours);
        if (!(hours > 0)) return send(res, 400, { error: 'Horas inválidas' });
        a.minutes = left(a) + Math.round(hours * 60);
        if (a.inUse) a.inUse.since = Date.now();
        db.payments.push({ date: new Date().toISOString(), email: a.email, hours, amount: Number(d.amount) || 0, note: String(d.note || '').slice(0, 200) });
        save(); return send(res, 200, { ok: true });
      }
      if (url === '/api/admin/setpass') { if (!d.pass) return send(res, 400, { error: 'Falta contraseña' }); a.pass = enc(String(d.pass)); save(); return send(res, 200, { ok: true }); }
      if (url === '/api/admin/delete') { db.accounts = db.accounts.filter(x => x !== a); save(); return send(res, 200, { ok: true }); }
    }
    send(res, 404, { error: 'No encontrado' });
  } catch (e) { console.error(e); send(res, 500, { error: 'Error interno' }); }
}).listen(PORT, '0.0.0.0', () => {
  const nets = Object.values(require('os').networkInterfaces()).flat().filter(n => n.family === 'IPv4' && !n.internal);
  console.log(`Local:  http://localhost:${PORT}`);
  nets.forEach(n => console.log(`Red:    http://${n.address}:${PORT}`));
  if (ADMIN_PASS === 'cambiame') console.log('AVISO: cambia la clave: ADMIN_PASS=tuclave node server.js');
});
