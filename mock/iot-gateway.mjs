// 本地 IoT 模拟网关。只实现 H5 用到的三个接口：
//   GET  /ext/v3/ai/device-list?homeId=...
//   POST /ext/v3/ai/control
//   POST /ext/v3/ai/scene
//
// 用于没有真实设备或不想操作真实设备时联调页面。真实环境把 IOT_MODE 设为 real，
// 由 src/iot-client.mjs 直接请求客户的 IoT 网关。
import http from 'node:http';

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

/**
 * @param {object} opts
 * @param {Array} opts.commands 指令表，来自 config/scenario.json
 * @param {{devices: Array}} opts.fixture 设备目录
 * @param {(kind: string, msg: string) => void} [opts.log]
 */
export function createGateway({ commands = [], fixture, log = () => {} } = {}) {
  const devices = (fixture?.devices || []).map((d) => ({
    ...d,
    onlineStatus: Number(d.onlineStatus) === 1 ? 1 : 0,
    state: {},
  }));
  const byName = new Map(devices.map((d) => [d.deviceName, d]));

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/ext/v3/ai/device-list') {
      const homeId = Number(url.searchParams.get('homeId') || 0);
      const data = devices.map(({ state, ...d }) => ({ ...d, homeId }));
      log('list', `homeId=${homeId} devices=${data.length}`);
      return send(res, 200, { success: true, code: 200, data });
    }

    if (req.method === 'POST' && url.pathname === '/ext/v3/ai/control') {
      const body = await readBody(req);
      const cmdList = Array.isArray(body.cmdList) ? body.cmdList : [];
      log('control', JSON.stringify(body));
      for (const item of cmdList) {
        const device = byName.get(item?.deviceName);
        if (!device) return send(res, 200, { success: false, code: 200, msg: `设备不存在：${item?.deviceName || ''}` });
        if (device.onlineStatus !== 1) return send(res, 200, { success: false, code: 200, msg: '设备离线' });
        const spec = commands.find((c) => c.cmd === item.cmd);
        if (!spec) return send(res, 200, { success: false, code: 200, msg: `指令不存在：${item.cmd || ''}` });
        const allowed = spec.params?.[item.param] || spec.params?.switch || [];
        if (!allowed.includes(item.value)) return send(res, 200, { success: false, code: 200, msg: `参数不合法：${item.param}=${item.value}` });
        device.state[item.param || 'switch'] = item.value;
        log('state', `${device.deviceName} ${item.cmd} ${item.param || 'switch'}=${item.value}`);
      }
      return send(res, 200, { success: true, code: 200, msg: 'OK' });
    }

    if (req.method === 'POST' && url.pathname === '/ext/v3/ai/scene') {
      const body = await readBody(req);
      log('scene', JSON.stringify(body));
      return send(res, 200, { success: true, code: 200, msg: 'OK' });
    }

    send(res, 404, { success: false, code: 404, msg: 'not found' });
  });

  return {
    server,
    listen(port, host, cb) { server.listen(port, host, cb); },
    close(cb) { server.close(cb); },
  };
}
