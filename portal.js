const http = require('http'), https = require('https'), { URL } = require('url');
const agent = new https.Agent({ rejectUnauthorized: false });
const LOGIN_URL = process.env.PORTAL_LOGIN || 'https://secure.etecsa.net:8443/LoginServlet';
const CHECK_URL = 'http://captive.apple.com/';
const START = process.env.PORTAL_START || 'http://www.cubadebate.cu/';
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';

function request(u, { method = 'GET', form = null, jar = {} } = {}, hops = 0) {
  return new Promise((resolve, reject) => {
    const url = new URL(u), tls = url.protocol === 'https:';
    const data = form ? new URLSearchParams(form).toString() : null;
    const headers = { 'User-Agent': UA, Accept: '*/*' };
    const ck = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
    if (ck) headers.Cookie = ck;
    if (data) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; headers['Content-Length'] = Buffer.byteLength(data); }
    const opts = { method, headers, timeout: 15000 };
    if (tls) opts.agent = agent;
    const req = (tls ? https : http).request(url, opts, res => {
      (res.headers['set-cookie'] || []).forEach(c => {
        const kv = c.split(';')[0], i = kv.indexOf('=');
        if (i > 0) jar[kv.slice(0, i).trim()] = kv.slice(i + 1);
      });
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          if (hops > 6) return reject(new Error('Demasiadas redirecciones'));
          return resolve(request(new URL(res.headers.location, url).href, { jar }, hops + 1));
        }
        resolve({ url: url.href, status: res.statusCode, text, jar });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Tiempo agotado (¿estás conectado a la red de ETECSA?)')));
    req.on('error', e => reject(new Error(e.message)));
    if (data) req.write(data);
    req.end();
  });
}

async function online() {
  try { const r = await request(CHECK_URL); return /<BODY>\s*Success\s*<\/BODY>/i.test(r.text); }
  catch { return false; }
}

const attrs = tag => {
  const o = {};
  tag.replace(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, k, a, b) => { o[k.toLowerCase()] = a !== undefined ? a : b; return ''; });
  return o;
};

async function loginPage() {
  const jar = {}; let u = START, r;
  for (let i = 0; i < 4; i++) {
    r = await request(u, { jar });
    if (/<form/i.test(r.text)) break;
    const m = /http-equiv=["']refresh["'][^>]*url=([^"'>\s]+)/i.exec(r.text) || /location(?:\.href)?\s*=\s*["']([^"']+)["']/i.exec(r.text);
    if (!m) break;
    u = new URL(m[1], r.url).href;
  }
  const forms = r.text.match(/<form[^>]*>/gi) || [];
  const f = forms.find(t => /LoginServlet/i.test(t)) || forms[0];
  if (!f) throw new Error('No se detecta el portal de ETECSA');
  const action = new URL(attrs(f).action || 'LoginServlet', r.url).href;
  const fields = {};
  (r.text.match(/<input[^>]*>/gi) || []).forEach(t => {
    const a = attrs(t);
    if (a.name && (a.type || '').toLowerCase() === 'hidden') fields[a.name] = a.value || '';
  });
  return { jar, action, fields };
}

function readSession(r, user, base) {
  const out = /(https?:\/\/[^"'\s<>]*LogoutServlet\?[^"'\s<>]*)/i.exec(r.text);
  if (out) return { url: out[1].replace(/&amp;/g, '&'), jar: r.jar };
  const uuid = /ATTRIBUTE_UUID[=":\s]*([A-Za-z0-9]+)/i.exec(r.text);
  if (uuid) {
    const csrf = /CSRFHFLAG[=":\s]*([A-Za-z0-9]+)/i.exec(r.text);
    const q = new URLSearchParams({ ATTRIBUTE_UUID: uuid[1], CSRFHFLAG: csrf ? csrf[1] : '', username: user });
    return { url: new URL('LogoutServlet?' + q, base).href, jar: r.jar };
  }
  return null;
}
const alertMsg = r => { const m = /alert\(\s*["']([^"']+)["']/i.exec(r.text); return m ? m[1] : null; };

async function login(user, pass) {
  if (await online()) throw new Error('Ya hay internet conectado (otra sesión abierta). Ciérrala primero.');
  let r = await request(LOGIN_URL, { method: 'POST', form: { username: user, password: pass } });
  let s = readSession(r, user, LOGIN_URL);
  if (s) return s;
  const err = alertMsg(r);
  if (err) throw new Error(err);
  if (await online()) return { url: null, jar: r.jar };
  const p = await loginPage();
  r = await request(p.action, { method: 'POST', form: { ...p.fields, username: user, password: pass }, jar: p.jar });
  s = readSession(r, user, p.action);
  if (s) return s;
  const err2 = alertMsg(r);
  if (err2) throw new Error(err2);
  if (await online()) return { url: null, jar: r.jar };
  throw new Error('El portal no aceptó la conexión o no respondió como se esperaba');
}

async function logout(s) {
  if (!s || !s.url) return true;
  const r = await request(s.url, { jar: s.jar || {} });
  if (r.status >= 400) throw new Error('El portal respondió ' + r.status);
  return true;
}

async function probe() {
  if (await online()) return { ok: false, error: 'Ya hay internet conectado: el portal no aparecerá hasta cerrar esa sesión.' };
  const r = await request(LOGIN_URL);
  return { ok: true, action: LOGIN_URL + ' (HTTP ' + r.status + ')' };
}

module.exports = { login, logout, probe };
