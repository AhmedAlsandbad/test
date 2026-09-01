/**
 * Local stand-in for the Openverse image API.
 *
 * The end-to-end suite must not depend on the public API being reachable, fast,
 * or returning the same rows twice — and many CI environments block outbound
 * HTTP entirely. This serves the response shape Openverse documents, so the
 * provider's retrieval, mapping and rendering paths are exercised for real
 * while the network is taken out of the equation.
 *
 * Point the app at it with OPENVERSE_API_BASE=http://127.0.0.1:<port>/
 */

import { createServer } from 'node:http';

/**
 * Deliberately varied: one row with every field populated, one missing
 * dimensions and licence version, one missing title and creator. That exercises
 * the mapper's optional-field handling rather than only the happy path.
 */
export const STUB_IMAGES = [
  {
    id: 'e2e-image-1',
    title: 'Wireless earbuds on a wooden desk',
    url: 'https://images.example.test/full/1.jpg',
    thumbnail: 'https://images.example.test/thumb/1.jpg',
    foreign_landing_url: 'https://images.example.test/photos/1',
    creator: 'Sara Photographer',
    license: 'by',
    license_version: '4.0',
    license_url: 'https://creativecommons.org/licenses/by/4.0/',
    provider: 'flickr',
    source: 'flickr',
    width: 2400,
    height: 1600,
    indexed_on: '2025-06-01T10:00:00Z',
  },
  {
    id: 'e2e-image-2',
    title: 'Earbuds charging case close-up',
    thumbnail: 'https://images.example.test/thumb/2.jpg',
    foreign_landing_url: 'https://images.example.test/photos/2',
    creator: 'Omar Studio',
    license: 'cc0',
    provider: 'museum',
    source: 'museum',
  },
  {
    id: 'e2e-image-3',
    thumbnail: 'https://images.example.test/thumb/3.jpg',
    foreign_landing_url: 'https://images.example.test/photos/3',
    license: 'by-nc',
    license_version: '3.0',
    provider: 'flickr',
    source: 'flickr',
    width: 1080,
    height: 1080,
  },
];

/**
 * Starts the stub. `mode` lets a test drive the provider's failure paths:
 * 'ok' | 'rate_limited' (429) | 'blocked' (403).
 */
export function startImageSourceStub({ port = 4010, mode = 'ok' } = {}) {
  let currentMode = mode;
  let requestCount = 0;

  const server = createServer((request, response) => {
    requestCount += 1;

    if (currentMode === 'rate_limited') {
      response.writeHead(429).end();
      return;
    }
    if (currentMode === 'blocked') {
      response.writeHead(403).end();
      return;
    }

    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({ result_count: STUB_IMAGES.length, results: STUB_IMAGES }),
    );
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${port}/`,
        setMode: (next) => {
          currentMode = next;
        },
        get requestCount() {
          return requestCount;
        },
        close: () => new Promise((done) => server.close(done)),
      }),
    );
  });
}

// Allow running standalone: `node test/e2e/image-source-stub.mjs`
if (process.argv[1]?.endsWith('image-source-stub.mjs')) {
  const port = Number(process.env.PORT ?? 4010);
  startImageSourceStub({ port }).then(({ url }) =>
    console.log(`image source stub listening on ${url}`),
  );
}
