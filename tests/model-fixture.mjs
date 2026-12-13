import { createServer } from 'node:http';

export function plan() {
  const opening = Object.fromEntries(['o1','o2','o3','o4','o5','d1','d2','d3','d4','d5']
    .map((id, index) => [id, { x: 20 + index * 6.4, y: index % 2 ? 28 : 61 }]));
  // Keep the defensive fixture clear of the existing back-cut waypoint throughout its flight.
  opening.d2 = { x:54, y:17 };
  return {
    title: '底线反切训练', description: '留出弱侧底线，再把球送到 2 号的切入点。',
    category: '半场进攻', tags: ['反切'], court: 'half', direction: 'right',
    frames: [
      { title: '开场', note: '进攻 1 号靠翼侧持球。', ball: 'o1', positions: opening, actions: [] },
      {
        title: '沿底线反切', note: '2 号近底线移动。', ball: 'o1',
        positions: { ...opening, o2: { x: 77, y: 79 } },
        actions: [{ kind: 'baseline', player: 'o2', target: null, defender: null, via: [{ x: 90, y: 91 }], label: '进攻 2 号从底线反切。' }]
      },
      {
        title: '反切接球', note: '1 号传球，2 号在近侧接住。', ball: 'o2',
        positions: { ...opening, o2: { x: 77, y: 79 } },
        actions: [{ kind: 'pass', player: 'o1', target: 'o2', defender: null, via: [], label: '进攻 1 号传给 2 号。' }]
      }
    ]
  };
}

export function upstreamResult(raw = plan()) {
  return { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(raw) }] }] };
}

export async function mockModel(onRequest = () => {}) {
  const server = createServer(async (request, response) => {
    try {
      let body = '';
      for await (const chunk of request) body += chunk;
      onRequest(request, JSON.parse(body));
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(upstreamResult()));
    } catch {
      response.writeHead(500).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  };
}
