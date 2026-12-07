import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const base = 'https://integrate.api.nvidia.com/v1';
const testKey = 'test-only-key';
const elements = new Map(Array.from(html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g), ([tag, id]) => {
    const events = new Map();
    return [id, {
        style: {},
        value: '',
        options: [],
        disabled: /\sdisabled\b/.test(tag),
        addEventListener(name, listener) { events.set(name, listener); },
        dispatch(name) { return events.get(name)?.(); },
        replaceChildren(...options) {
            this.options = options;
            this.value = options[0]?.value || '';
        }
    }];
}));
const get = id => elements.get(id);
const key = get('apiKeyInput');
const model = get('modelSelect');
const load = get('loadModelsBtn');
const start = get('startTestBtn');
const hint = get('modelHint');
const requests = [];
let problem;

runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    document: {
        getElementById: get,
        querySelector: () => ({ content: base }),
        querySelectorAll: () => []
    },
    location: { origin: 'http://127.0.0.1:8000' },
    window: { location: { protocol: 'http:' } },
    Option: class { constructor(text, value) { Object.assign(this, { text, value }); } },
    AbortController, URL, setTimeout, clearTimeout,
    setInterval: () => {},
    fetch: async (url, options) => {
        requests.push({ url, ...options });
        if (url.endsWith('/models')) {
            if (problem) {
                return Response.json(problem, { status: 403, headers: { 'Content-Type': 'application/problem+json' } });
            }
            if (options.headers.Authorization !== `Bearer ${testKey}`) {
                return Response.json({ error: { message: 'Invalid key' } }, { status: 401 });
            }
            return Response.json({ data: [{ id: 'vendor/z' }, { id: 'vendor/a' }, { id: 'vendor/z' }] });
        }
        const { messages } = JSON.parse(options.body);
        const content = messages[1].content === 'test question' ? 'Baseline result' : 'Framework result';
        return Response.json({ choices: [{ message: { content } }] });
    }
});

function setKey(value) {
    key.value = value;
    key.dispatch('input');
}

assert.ok(start.disabled && model.disabled && load.disabled);
setKey('bad-key');
await load.dispatch('click');
assert.match(hint.textContent, /HTTP 401/);
assert.match(hint.textContent, /Invalid key/);
assert.ok(!load.disabled && model.disabled && start.disabled);

setKey(testKey);
key.dispatch('change');
await setImmediate();
assert.equal(requests[1].url, `${base}/models`);
assert.equal(requests[1].method, 'GET');
assert.deepEqual(Array.from(model.options, option => option.value), ['', 'vendor/a', 'vendor/z']);
assert.ok(!model.disabled && start.disabled);

model.value = 'vendor/z';
model.dispatch('change');
get('questionInput').value = 'test question';
await start.dispatch('click');
const completions = requests.slice(2);
assert.equal(completions.length, 2);
for (const { url, method, headers, body } of completions) {
    assert.equal(url, `${base}/chat/completions`);
    assert.equal(method, 'POST');
    assert.equal(headers.Authorization, `Bearer ${testKey}`);
    const payload = JSON.parse(body);
    assert.equal(payload.model, 'vendor/z');
    assert.deepEqual(payload.messages.map(message => message.role), ['system', 'user']);
    assert.match(payload.messages[1].content, /test question/);
}
assert.match(get('baselineContentArea').innerHTML, /Baseline result/);
assert.match(get('frameworkContentArea').innerHTML, /Framework result/);

get('apiBaseInput').value = '/proxy/v1/';
get('apiBaseInput').dispatch('input');
assert.ok(model.disabled && model.options.length === 1 && start.disabled);
await load.dispatch('click');
assert.equal(requests.at(-1).url, 'http://127.0.0.1:8000/proxy/v1/models');
assert.ok(!model.disabled && start.disabled);

problem = { detail: 'Authorization failed' };
await load.dispatch('click');
assert.match(hint.textContent, /HTTP 403 · Authorization failed/);

problem = { title: 'Forbidden', error: { message: 'Legacy error' } };
await load.dispatch('click');
assert.match(hint.textContent, /HTTP 403 · Forbidden/);

console.log('NVIDIA mocked fetch: discovery, HTTP 401 recovery, model selection, both comparisons, proxy configuration, and HTTP 403 problem details passed.');
