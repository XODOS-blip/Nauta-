const fs = require('fs');
function patch(file, pairs) {
  let s = fs.readFileSync(file, 'utf8');
  if (file === 'server.js' && s.includes("require('./portal')")) { console.log('Ya estaba aplicado: ' + file); return; }
  if (file === 'index.html' && s.includes('probe()')) { console.log('Ya estaba aplicado: ' + file); return; }
  for (const [a, b] of pairs) {
    if (!s.includes(a)) { console.error('NO ENCONTRADO en ' + file + ': ' + a.slice(0, 70)); process.exit(1); }
    s = s.replace(a, () => b);
  }
  fs.writeFileSync(file, s);
  console.log('OK ' + file);
}
patch('server.js', [
  [`const PORT = process.env.PORT || 3000;`,
   `const PORT = process.env.PORT || 3000;
const portal = require('./portal');
const BOT = process.env.BOT !== '0'; // BOT=0 desactiva la conexión automática
let busy = false;`],
  [`      a.inUse = { ip, since: Date.now() }; save();`,
   `      let logout = null;
      if (BOT) {
        if (busy || db.accounts.some(x => x.inUse)) return send(res, 409, { error: 'Hay otra cuenta conectada o conectándose.' });
        busy = true;
        try { logout = await portal.login(a.email, dec(a.pass)); }
        catch (e) { return send(res, 502, { error: 'No se pudo conectar: ' + e.message }); }
        finally { busy = false; }
      }
      a.inUse = { ip, since: Date.now(), logout }; save();`],
  [`      stop(a); save();`,
   `      if (BOT && a.inUse.logout) {
        try { await portal.logout(a.inUse.logout); }
        catch (e) { if (!isAdmin(req)) return send(res, 502, { error: 'No se pudo cerrar la sesión: ' + e.message + '. Reintenta.' }); }
      }
      stop(a); save();`],
  [`      if (url === '/api/admin/pass') {`,
   `      if (url === '/api/admin/probe') { try { return send(res, 200, await portal.probe()); } catch (e) { return send(res, 200, { ok: false, error: e.message }); } }
      if (url === '/api/admin/pass') {`]
]);
patch('index.html', [
  [`c.append(r);L.append(c);`,
   `if(isAdmin&&a.inUse&&!a.mine)r.append(btn('Forzar cierre',()=>api('/api/stop',{id:a.id}),'r'));
    c.append(r);L.append(c);`],
  [`<h2>Pagos / recargas</h2>`,
   `<div class="card"><b>Conexión automática</b><div class="m" id="pr">Comprueba si el servidor detecta el portal de ETECSA.</div><button class="g" onclick="probe()">Probar portal</button></div>
  <h2>Pagos / recargas</h2>`],
  [`refresh();setInterval(`,
   `async function probe(){$('pr').textContent='Probando...';try{const r=await api('/api/admin/probe');$('pr').textContent=r.ok?'Portal detectado ✔ '+r.action:'No detectado: '+r.error;}catch(e){$('pr').textContent=e.message;}}
refresh();setInterval(`]
]);
