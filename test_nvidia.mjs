import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const origin = 'https://example.netlify.app';
const base = `${origin}/v1`;
const testKey = 'test-only-key';
const recommended = 'z-ai/glm-5.3-flash';
const renders = new Map();
const elements = new Map(Array.from(html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g), ([tag, id]) => {
    const events = new Map();
    return [id, {
        style: {},
        value: '',
        options: [],
        disabled: /\sdisabled\b/.test(tag),
        set innerHTML(value) {
            if (!renders.has(id)) renders.set(id, []);
            renders.get(id).push(value);
        },
        get innerHTML() { return renders.get(id)?.at(-1); },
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
let onlyReasoning = false;
let catalog;

function eventStream() {
    const events = [
        ': keepalive\r\n\r\n',
        'data: {"choices":[{"delta":{"reasoning_content":"hidden"}}]}\r\n\r\n',
        ...(onlyReasoning ? [] : [
            'data: {"choices":[{"delta":{"content":"Baseline "}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"result 你好"}}]}\r\n\r\n'
        ]),
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n'
    ];
    const bytes = new TextEncoder().encode(events.join(''));
    const stream = new ReadableStream({
        start(controller) {
            for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
            controller.close();
        }
    });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
}

runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    document: {
        getElementById: get,
        querySelectorAll: () => []
    },
    location: { origin },
    window: { location: { protocol: 'https:' } },
    Option: class { constructor(text, value) { Object.assign(this, { text, value }); } },
    AbortController, TextDecoder, URL, setTimeout, clearTimeout,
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
            const ids = catalog ?? [
                'vendor/z', 'vendor/a', 'vendor/z', recommended, 'safety-lab/llama-chat',
                'nvidia/embed-qa', 'nvidia/nvclip', 'nvidia/nemoguard', 'nvidia/content-safety',
                'nvidia/video-detector', 'nvidia/nemoretriever', 'fastino/gliner2-pii',
                'bigcode/starcoder2', 'nvidia/riva-translate', 'nvidia/ising-calibration'
            ];
            return Response.json({ data: ids.map(id => ({ id })) });
        }
        const { messages } = JSON.parse(options.body);
        if (messages[1].content === 'test question') return eventStream();
        return Response.json({ choices: [{ message: { content: 'Framework result' } }] });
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
assert.deepEqual(Array.from(model.options, option => option.value), [recommended, 'safety-lab/llama-chat', 'vendor/a', 'vendor/z']);
assert.equal(model.value, recommended);
assert.ok(!model.disabled && !start.disabled);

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
    assert.equal(payload.stream, true);
    assert.deepEqual(payload.messages.map(message => message.role), ['system', 'user']);
    assert.match(payload.messages[1].content, /test question/);
}
assert.match(get('baselineContentArea').innerHTML, /Baseline result/);
assert.match(get('baselineContentArea').innerHTML, /Baseline result 你好/);
assert.doesNotMatch(get('baselineContentArea').innerHTML, /hidden/);
assert.match(get('frameworkContentArea').innerHTML, /Framework result/);
assert.ok(renders.get('baselineContentArea').some(render => /正在推理.*hidden/.test(render)));
assert.ok(renders.get('baselineContentArea').some(render => /正在生成正文/.test(render)));

onlyReasoning = true;
await start.dispatch('click');
assert.match(get('baselineContentArea').innerHTML, /未完成 \/ 仅推理\s*hidden/);
assert.match(get('baselineScoreBadge').innerHTML, /—/);
assert.match(get('frameworkScoreBadge').innerHTML, /\d/);
assert.match(get('statusMessage').textContent, /对比未完成/);

get('apiBaseInput').value = '/proxy/v1/';
get('apiBaseInput').dispatch('input');
assert.ok(model.disabled && model.options.length === 1 && start.disabled);
await load.dispatch('click');
assert.equal(requests.at(-1).url, `${origin}/proxy/v1/models`);
assert.ok(!model.disabled && !start.disabled);

problem = { detail: 'Authorization failed' };
await load.dispatch('click');
assert.match(hint.textContent, /HTTP 403 · Authorization failed/);

problem = { title: 'Forbidden', error: { message: 'Legacy error' } };
await load.dispatch('click');
assert.match(hint.textContent, /HTTP 403 · Forbidden/);

problem = null;
catalog = ['nvidia/embed-qa', 'lab/video-detector'];
await load.dispatch('click');
assert.deepEqual(Array.from(model.options, option => option.value), ['', 'lab/video-detector', 'nvidia/embed-qa']);
assert.match(hint.textContent, /已显示完整列表/);
assert.ok(!model.disabled && start.disabled);

console.log('NVIDIA mocked fetch: model filtering and default, HTTP errors, live reasoning and answer progress, reasoning and JSON fallbacks, and proxy configuration passed.');
