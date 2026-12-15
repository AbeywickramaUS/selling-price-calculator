const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');

const PORT = 8080;
const ROOT = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function getLocalIP() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return 'localhost';
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const safePath = urlPath === '/' ? '/index.html' : urlPath;
  const filePath = path.join(ROOT, safePath);

  if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    const ip = getLocalIP();
    console.log('');
    console.log('  LKR Selling Price Calculator is already running!');
    console.log('  -------------------------------------------------');
    console.log('  Open on this PC:  http://localhost:' + PORT);
    console.log('  Open on mobile:   http://' + ip + ':' + PORT + '  (same Wi-Fi)');
    console.log('');
    setTimeout(() => process.exit(0), 2500);
    return;
  }
  console.error(err);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  const ip = getLocalIP();
  console.log('');
  console.log('  LKR Selling Price Calculator is running!');
  console.log('  -----------------------------------------');
  console.log('  Open on this PC:  http://localhost:' + PORT);
  console.log('  Open on mobile:   http://' + ip + ':' + PORT + '  (same Wi-Fi)');
  console.log('');
  console.log('  Keep this window open while using the calculator.');
  console.log('  Close this window when you are done.');
  console.log('');
});
