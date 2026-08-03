import test from 'node:test';
import assert from 'node:assert/strict';

import { isValidTagName } from '../src/wrap.js';
import { suggestTagName } from '../src/sections.js';

/**
 * Stand-in for the preset side of getContext().
 *
 * `stored` is what the host would hold in the preset's extensions field, so a write followed by a
 * cache invalidation reads back the same way it would in the app.
 */
function stubContext({ preset = 'Preset A', prompts = [], stored = null, mainApi = 'openai', failWrites = false, failPresets = [] } = {}) {
    const state = {
        preset,
        prompts,
        stored,
        writes: [],
        reads: 0,
        failWrites,
        failPresets: new Set(failPresets),
        toasts: [],
        managerAvailable: true,
        blockWrites: false,
        writeReleases: [],
        activeWrites: 0,
        maxActiveWrites: 0,
    };

    globalThis.toastr = { error: (message, title) => state.toasts.push({ message, title }) };

    globalThis.SillyTavern = {
        getContext: () => ({
            mainApi,
            promptManager: { serviceSettings: { prompts: state.prompts } },
            getPresetManager: (apiId) => (apiId === 'openai' && state.managerAvailable ? {
                getSelectedPresetName: () => state.preset,
                readPresetExtensionField: ({ path }) => {
                    state.reads++;
                    assert.equal(path, 'promptTags');
                    return state.stored;
                },
                writePresetExtensionField: async ({ name, path, value }) => {
                    state.writes.push({ name, path, value });
                    state.activeWrites++;
                    state.maxActiveWrites = Math.max(state.maxActiveWrites, state.activeWrites);
                    try {
                        if (state.blockWrites) {
                            await new Promise(resolve => state.writeReleases.push(resolve));
                        }
                        if (state.failWrites || state.failPresets.has(name)) {
                            throw new Error('server refused the preset');
                        }
                        state.stored = value;
                    } finally {
                        state.activeWrites--;
                    }
                },
            } : null),
        }),
    };

    return state;
}

const store = await import('../src/preset-store.js');

function reset(options) {
    const state = stubContext(options);
    store.invalidatePresetCache();
    return state;
}

test('normalizePresetData rejects prototype-poisoning keys', () => {
    // Preset files arrive as JSON, and JSON.parse makes "__proto__" a real own key rather than
    // reassigning the prototype the way an object literal would. This is the shape that matters.
    const raw = JSON.parse(`{
        "rules": {
            "__proto__": { "enabled": true, "tag": "bad" },
            "constructor": { "enabled": true, "tag": "bad" },
            "prototype": { "enabled": true, "tag": "bad" },
            "good": { "enabled": true, "tag": "good" }
        }
    }`);

    const data = store.normalizePresetData(raw);

    assert.deepEqual(Object.keys(data.rules), ['good']);
    assert.equal({}.tag, undefined, 'Object.prototype was polluted');
});

test('normalizePresetData refuses a rules container with a tampered prototype', () => {
    const rules = Object.create({ inherited: { enabled: true, tag: 'bad' } });
    rules.good = { enabled: true, tag: 'good' };

    // Fail closed: a container that is not a plain object is not trusted at all.
    assert.deepEqual(store.normalizePresetData({ rules }).rules, {});
});

test('normalizePresetData drops unusable identifiers and non-object rules', () => {
    const data = store.normalizePresetData({
        rules: {
            '': { enabled: true },
            [' '.repeat(3)]: { enabled: true },
            ['x'.repeat(201)]: { enabled: true },
            'text': 'not an object',
            'listed': ['nope'],
            'kept': { enabled: true, tag: 'kept' },
        },
    });

    assert.deepEqual(Object.keys(data.rules), ['kept']);
});

test('normalizePresetData enforces the rule cap', () => {
    const rules = {};
    for (let i = 0; i < store.MAX_PRESET_RULES + 25; i++) {
        rules[`prompt-${i}`] = { enabled: true, tag: 'tag' };
    }

    const data = store.normalizePresetData({ rules });
    assert.equal(Object.keys(data.rules).length, store.MAX_PRESET_RULES);
});

test('normalizePresetData fills missing rule fields and coerces bad types', () => {
    const data = store.normalizePresetData({ rules: { one: { enabled: 'yes', tag: 5 } } });

    assert.deepEqual(data.rules.one, { enabled: false, tag: 'prompt', template: '', advanced: false });
    assert.equal(data.version, 1);
    assert.equal(data.profileId, '');
});

test('a missing preset field yields empty rules rather than throwing', () => {
    reset({ stored: null });
    assert.deepEqual(store.getPresetRuleOverrides(), {});
    assert.equal(store.getPresetProfileId(), '');
});

test('listPresetPrompts excludes per-message identifiers and block markers', () => {
    reset({
        prompts: [
            { identifier: 'main', name: 'Main Prompt' },
            { identifier: 'chatHistory', name: 'Chat History', marker: true },
            { identifier: 'dialogueExamples', name: 'Chat Examples', marker: true },
            { identifier: 'chatHistory-0', name: 'A message' },
            { identifier: 'dialogueExamples 1', name: 'An example' },
            { identifier: 'toolCall-3', name: 'A tool call' },
            { identifier: 'e7c1f0a2-house', name: 'House Rules' },
        ],
    });

    assert.deepEqual(store.listPresetPrompts(['main']).map(p => p.identifier), ['main', 'e7c1f0a2-house']);
});

test('listPresetPrompts marks known sections and suggests a tag from the name', () => {
    reset({ prompts: [{ identifier: 'e7c1f0a2', name: 'House Rules!' }, { identifier: 'main', name: 'Main Prompt' }] });

    const [custom, known] = store.listPresetPrompts(['main']);
    assert.equal(custom.isKnownSection, false);
    assert.equal(custom.suggestedTag, 'house_rules');
    assert.equal(known.isKnownSection, true);
});

test('listPresetPrompts falls back to the identifier when a prompt has no name', () => {
    reset({ prompts: [{ identifier: 'unnamed-1' }, { identifier: 'blank', name: '   ' }] });

    assert.deepEqual(store.listPresetPrompts().map(p => p.label), ['unnamed-1', 'blank']);
});

test('listPresetPrompts ignores duplicate identifiers', () => {
    reset({ prompts: [{ identifier: 'main', name: 'First' }, { identifier: 'main', name: 'Second' }] });

    assert.deepEqual(store.listPresetPrompts().map(p => p.label), ['First']);
});

test('a burst of edits produces one write carrying every change', async () => {
    const state = reset({ prompts: [{ identifier: 'custom', name: 'Custom' }] });

    store.setPresetRule('custom', { enabled: true, tag: 'a' });
    store.setPresetRule('custom', { enabled: true, tag: 'ab' });
    store.setPresetRule('custom', { enabled: true, tag: 'abc' });
    assert.equal(state.writes.length, 0, 'writes should be deferred');

    await store.flushPresetWrites();

    assert.equal(state.writes.length, 1);
    assert.equal(state.writes[0].path, 'promptTags');
    assert.equal(state.writes[0].name, 'Preset A');
    assert.equal(state.writes[0].value.rules.custom.tag, 'abc');
});

test('reads are cached per preset and refresh after invalidation', async () => {
    const state = reset({ stored: { rules: { custom: { enabled: true, tag: 'first' } } } });

    assert.equal(store.getPresetRuleOverrides().custom.tag, 'first');
    const readsAfterFirst = state.reads;
    store.getPresetRuleOverrides();
    assert.equal(state.reads, readsAfterFirst, 'the second read should come from the cache');

    state.stored = { rules: { custom: { enabled: true, tag: 'second' } } };
    assert.equal(store.getPresetRuleOverrides().custom.tag, 'first', 'stale until invalidated');

    store.invalidatePresetCache();
    assert.equal(store.getPresetRuleOverrides().custom.tag, 'second');
});

test('equipping another preset reads that preset\'s own rules', async () => {
    const state = reset({ prompts: [{ identifier: 'custom', name: 'Custom' }] });
    store.setPresetRule('custom', { enabled: true, tag: 'from_a' });
    await store.flushPresetWrites();

    state.preset = 'Preset B';
    state.stored = { rules: { custom: { enabled: true, tag: 'from_b' } } };
    store.invalidatePresetCache();

    assert.equal(store.getPresetRuleOverrides().custom.tag, 'from_b');
});

test('edits for two presets are retained when the selection changes before flushing', async () => {
    const state = reset({ prompts: [{ identifier: 'custom', name: 'Custom' }] });
    store.setPresetRule('custom', { enabled: true, tag: 'from_a' });

    state.preset = 'Preset B';
    state.stored = null;
    store.invalidatePresetCache();
    store.setPresetRule('custom', { enabled: true, tag: 'from_b' });
    await store.flushPresetWrites();

    assert.deepEqual(state.writes.map(write => [write.name, write.value.rules.custom.tag]), [
        ['Preset A', 'from_a'],
        ['Preset B', 'from_b'],
    ]);
});

test('clearPresetRule removes a single entry and clearAll empties the map', async () => {
    reset({ prompts: [{ identifier: 'one', name: 'One' }, { identifier: 'two', name: 'Two' }] });

    store.setPresetRule('one', { enabled: true, tag: 'one' });
    store.setPresetRule('two', { enabled: true, tag: 'two' });
    await store.flushPresetWrites();
    assert.deepEqual(Object.keys(store.getPresetRuleOverrides()).sort(), ['one', 'two']);

    store.clearPresetRule('one');
    await store.flushPresetWrites();
    assert.deepEqual(Object.keys(store.getPresetRuleOverrides()), ['two']);

    store.clearAllPresetRules();
    await store.flushPresetWrites();
    assert.deepEqual(store.getPresetRuleOverrides(), {});
});

test('setPresetRules applies a group of overrides atomically', async () => {
    const state = reset({ prompts: [{ identifier: 'one' }, { identifier: 'two' }] });

    assert.equal(store.setPresetRules({
        one: { enabled: false, tag: 'one' },
        two: { enabled: false, tag: 'two' },
    }), true);
    await store.flushPresetWrites();

    assert.equal(state.writes.length, 1);
    assert.deepEqual(Object.keys(state.stored.rules).sort(), ['one', 'two']);
});

test('setPresetRule refuses identifiers that must never be block tagged', () => {
    reset({});

    assert.equal(store.setPresetRule('chatHistory-0', { enabled: true, tag: 'x' }), false);
    assert.equal(store.setPresetRule('chatHistory', { enabled: true, tag: 'x' }), false);
    assert.equal(store.setPresetRule('__proto__', { enabled: true, tag: 'x' }), false);
    assert.deepEqual(store.getPresetRuleOverrides(), {});
});

test('the preset scope is unavailable off Chat Completion', () => {
    reset({ mainApi: 'textgenerationwebui', stored: { rules: { custom: { enabled: true, tag: 'x' } } } });

    assert.equal(store.isPresetScopeAvailable(), false);
    assert.deepEqual(store.getPresetRuleOverrides(), {});
    assert.deepEqual(store.listPresetPrompts(), []);
    assert.equal(store.setPresetRule('custom', { enabled: true, tag: 'x' }), false);
});

test('profile bindings round-trip', async () => {
    reset({});

    store.setPresetProfileId('profile-uuid');
    await store.flushPresetWrites();
    assert.equal(store.getPresetProfileId(), 'profile-uuid');

    store.setPresetProfileId('');
    await store.flushPresetWrites();
    assert.equal(store.getPresetProfileId(), '');
});

test('a failed save is reported, retained, and can be retried', async () => {
    const state = reset({
        prompts: [{ identifier: 'custom', name: 'Custom' }],
        stored: { rules: { custom: { enabled: true, tag: 'original' } } },
        failWrites: true,
    });

    store.setPresetRule('custom', { enabled: true, tag: 'doomed' });
    await assert.rejects(() => store.flushPresetWrites(), /server refused the preset/);

    assert.equal(state.toasts.length, 1);
    assert.match(state.toasts[0].message, /Preset A/);
    assert.equal(store.getPresetRuleOverrides().custom.tag, 'doomed');
    assert.equal(store.getPresetWriteState().status, 'error');

    state.failWrites = false;
    await store.flushPresetWrites();
    assert.equal(state.writes.length, 2);
    assert.equal(state.stored.rules.custom.tag, 'doomed');
    assert.equal(store.getPresetWriteState().status, 'saved');
});

test('a failed preset does not starve writes for later presets', async () => {
    const state = reset({
        prompts: [{ identifier: 'custom', name: 'Custom' }],
        failPresets: ['Preset A'],
    });
    store.setPresetRule('custom', { enabled: true, tag: 'from_a' });

    state.preset = 'Preset B';
    state.stored = null;
    store.invalidatePresetCache();
    store.setPresetRule('custom', { enabled: true, tag: 'from_b' });

    await assert.rejects(() => store.flushPresetWrites(), /server refused the preset/);
    assert.deepEqual(state.writes.map(write => write.name), ['Preset A', 'Preset B']);
    assert.equal(store.getPresetWriteState('Preset A').status, 'error');
    assert.equal(store.getPresetWriteState('Preset B').status, 'saved');

    state.failPresets.clear();
    await store.flushPresetWrites();
    assert.deepEqual(state.writes.map(write => write.name), ['Preset A', 'Preset B', 'Preset A']);
});

test('a pending write survives temporary preset-manager unavailability', async () => {
    const state = reset({ prompts: [{ identifier: 'custom', name: 'Custom' }] });
    store.setPresetRule('custom', { enabled: true, tag: 'kept' });
    state.managerAvailable = false;

    await assert.rejects(() => store.flushPresetWrites(), /manager is unavailable/);
    assert.equal(store.getPresetWriteState('Preset A').status, 'error');

    state.managerAvailable = true;
    await store.flushPresetWrites();
    assert.equal(state.stored.rules.custom.tag, 'kept');
});

test('preset writes are serialized and a newer revision wins', async () => {
    const state = reset({ prompts: [{ identifier: 'custom', name: 'Custom' }] });
    state.blockWrites = true;
    store.setPresetRule('custom', { enabled: true, tag: 'first' });
    const firstFlush = store.flushPresetWrites();
    await new Promise(resolve => setImmediate(resolve));

    store.setPresetRule('custom', { enabled: true, tag: 'second' });
    const secondFlush = store.flushPresetWrites();
    assert.equal(state.activeWrites, 1);
    assert.equal(state.writeReleases.length, 1);

    state.writeReleases.shift()();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state.activeWrites, 1);
    assert.equal(state.writeReleases.length, 1);
    state.writeReleases.shift()();

    await Promise.all([firstFlush, secondFlush]);
    assert.equal(state.maxActiveWrites, 1);
    assert.deepEqual(state.writes.map(write => write.value.rules.custom.tag), ['first', 'second']);
    assert.equal(state.stored.rules.custom.tag, 'second');
});

test('a failed save on the debounce timer does not raise an unhandled rejection', async () => {
    const state = reset({ prompts: [{ identifier: 'custom', name: 'Custom' }], failWrites: true });
    const rejections = [];
    const onRejection = (reason) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);

    try {
        store.setPresetRule('custom', { enabled: true, tag: 'doomed' });
        // Outlast the debounce so the timer, not flushPresetWrites, performs the write.
        await new Promise(resolve => setTimeout(resolve, 600));
        await new Promise(resolve => setImmediate(resolve));

        assert.equal(state.writes.length, 1, 'the timer should have attempted the write');
        assert.deepEqual(rejections, []);
    } finally {
        process.off('unhandledRejection', onRejection);
        state.failWrites = false;
        await store.flushPresetWrites();
    }
});

test('suggestTagName always produces a valid tag name', () => {
    const cases = ['House Rules!', '3rd Person', '🙂🙂', '', '   ', '---', 'a'.repeat(300), 'Style — Guide'];

    for (const input of cases) {
        const tag = suggestTagName(input);
        assert.equal(isValidTagName(tag), true, `"${input}" produced an invalid tag: "${tag}"`);
    }

    assert.equal(suggestTagName('3rd Person'), 'p_3rd_person');
    assert.equal(suggestTagName('🙂🙂'), 'prompt');
});
