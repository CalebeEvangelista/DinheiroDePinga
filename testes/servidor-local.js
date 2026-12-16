// Abre o sistema em http://localhost:5050 ligado SÓ nos emuladores (login e banco de mentira).
// Use: bash testes/local.sh (com SW=1 na frente, liga também o cache do app pra testar sem internet). O index.html do projeto não é alterado; a troca é feita na hora de servir.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const RAIZ = path.join(__dirname, '..');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };

function trocar(html, de, para) {
  if (!html.includes(de)) throw new Error('Trecho não encontrado no index.html: ' + de);
  return html.replaceAll(de, para);
}
function paraEmulador(html) {
  html = trocar(html, 'dinheirodepinga-71832', 'demo-pinga');
  html = html.replace(/apiKey: "[^"]+"/, 'apiKey: "chave-falsa"');
  html = trocar(html, 'getAuth, signInWithEmailAndPassword', 'connectAuthEmulator, getAuth, signInWithEmailAndPassword');
  html = trocar(html, 'initializeFirestore, persistentLocalCache', 'connectFirestoreEmulator, initializeFirestore, persistentLocalCache');
  const abreBanco = 'persistentMultipleTabManager()})});';
  html = trocar(html, abreBanco, `${abreBanco}
connectAuthEmulator(auth, 'http://127.0.0.1:9199', {disableWarnings:true});
connectFirestoreEmulator(db, '127.0.0.1', ${process.env.PORTA_BANCO || 8187});`);
  return process.env.SW ? html : trocar(html, "register('sw.js')", "register('sw-desligado.js')");
}
http.createServer((req, res) => {
  const nome = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
  const arq = path.join(RAIZ, path.basename(nome));
  if (!fs.existsSync(arq) || !TIPOS[path.extname(arq)]) { res.writeHead(404).end(); return; }
  let corpo = fs.readFileSync(arq);
  if (path.basename(arq) === 'index.html') corpo = paraEmulador(corpo.toString('utf8'));
  if (path.basename(arq) === 'sw.js') corpo = corpo.toString('utf8').replace("if (url.hostname", "if (url.port === '8187' || url.port === '8188' || url.port === '9199') return;\n  if (url.hostname");
  res.writeHead(200, { 'content-type': TIPOS[path.extname(arq)], 'cache-control': 'no-store' }).end(corpo);
}).listen(5050, '127.0.0.1', () => console.log('Local em http://localhost:5050'));
