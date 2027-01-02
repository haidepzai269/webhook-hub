// Đích thử cho docs/MCP.md: trả lỗi cho tới khi mở http://localhost:4555/fix. Chỉ dùng ở máy local.
//   node examples/mcp-demo/destination.js          -> trả 503 (hết 6 lần gửi mới DEAD, khoảng 2 giờ 36 phút)
//   STATUS=400 node examples/mcp-demo/destination.js  -> trả 400 (lỗi không retry: DEAD ngay)
const http = require('http');

let status = Number(process.env.STATUS || 503);
const port = Number(process.env.PORT || 4555);

http
  .createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/fix') {
      status = 200;
      return res.end('fixed: returning 200 from now on\n');
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      let json = {};
      try {
        json = JSON.parse(body);
      } catch {
        /* không phải JSON */
      }
      // Hub kiểm endpoint lúc đăng ký: trả lại challenge.
      if (json.type === 'endpoint.verification') {
        return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ challenge: json.challenge }));
      }
      console.log(new Date().toISOString(), json.type || req.url, '->', status);
      res.writeHead(status).end(status === 200 ? 'ok' : 'order service is down');
    });
  })
  .listen(port, () => console.log(`destination on :${port}, answering ${status}`));
