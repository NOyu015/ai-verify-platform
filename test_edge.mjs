import assert from 'node:assert/strict';
import nvidia from './netlify/edge-functions/nvidia.js';

const route = 'https://preview.example/v1/chat/completions';
assert.equal((await nvidia(new Request(route))).status, 405);
assert.equal((await nvidia(new Request('https://preview.example/v1/other'))).status, 404);

const body = '{"stream":true}';
const encoder = new TextEncoder();
const first = encoder.encode('data: first\n\n');
const last = encoder.encode('data: [DONE]\n\n');
let streamController;
const stream = new ReadableStream({ start(controller) { streamController = controller; } });
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://integrate.api.nvidia.com/v1/chat/completions');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.get('Authorization'), 'Bearer test-only-key');
    assert.equal(options.headers.get('Accept'), 'text/event-stream');
    assert.equal(options.headers.get('Cookie'), null);
    assert.equal(new TextDecoder().decode(options.body), body);
    assert.equal(options.redirect, 'error');
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
};
try {
    const response = await nvidia(new Request(route, {
        method: 'POST', body,
        headers: {
            Authorization: 'Bearer test-only-key',
            Accept: 'text/event-stream',
            'Content-Type': 'application/json',
            Cookie: 'unrelated=test'
        }
    }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'text/event-stream');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const reader = response.body.getReader();
    streamController.enqueue(first);
    assert.deepEqual((await reader.read()).value, first);
    streamController.enqueue(last);
    streamController.close();
    assert.deepEqual((await reader.read()).value, last);
    assert.ok((await reader.read()).done);
} finally {
    globalThis.fetch = realFetch;
}
console.log('Netlify Edge Function: route validation, request forwarding, and unbuffered SSE passed.');
