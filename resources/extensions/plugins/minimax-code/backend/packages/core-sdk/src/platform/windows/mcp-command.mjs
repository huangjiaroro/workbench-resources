import { request as httpRequest } from 'node:http';

// The long Windows command must not inherit fetch/Undici's response-header deadline.
// This local request has no total deadline; command cancellation belongs to the Run.
export function requestWindowsCommand(port, token, body) {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path: '/v1/core-tools',
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      },
      (response) => {
        const chunks = [];
        let bytes = 0;
        response.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > 2_000_000) {
            response.destroy(new Error('Workbench tool response exceeded the result limit'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('error', reject);
        response.on('aborted', () => reject(new Error('Workbench tool response interrupted')));
        response.on('end', () =>
          resolve({
            status: response.statusCode,
            ok: response.statusCode >= 200 && response.statusCode < 300,
            json: async () => JSON.parse(Buffer.concat(chunks).toString('utf8')),
          })
        );
      }
    );
    request.on('error', reject);
    request.end(body);
  });
}
