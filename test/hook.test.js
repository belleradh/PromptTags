import test from 'node:test';
import assert from 'node:assert/strict';

import { installHook, setHookActive, uninstallHook } from '../src/hook.js';
import { invalidatePresetCache } from '../src/preset-store.js';

function stubContext(promptManager, { preset = false, presetStored = null, prompts = [] } = {}) {
    setHookActive(true);
    const state = { presetStored };
    const context = {
        promptManager,
        extensionSettings: {},
        chatMetadata: null,
        mainApi: preset ? 'openai' : 'textgenerationwebui',
        saveSettingsDebounced() {},
        substituteParams: value => value,
        getPresetManager: (apiId) => (preset && apiId === 'openai' ? {
            getSelectedPresetName: () => 'Preset A',
            readPresetExtensionField: () => state.presetStored,
            writePresetExtensionField: async ({ value }) => { state.presetStored = value; },
        } : null),
    };
    if (promptManager) {
        promptManager.serviceSettings = { prompts };
    }
    globalThis.SillyTavern = { getContext: () => context };
    invalidatePresetCache();
    return context;
}

test('hook cleanup restores the original owner', () => {
    const original = function preparePrompt() {
        return { identifier: 'personaDescription', content: 'body' };
    };
    const manager = { preparePrompt: original };
    stubContext(manager);

    assert.equal(installHook(), true);
    assert.notEqual(manager.preparePrompt, original);
    uninstallHook();
    assert.equal(manager.preparePrompt, original);
});

test('a prompt that exists only in the preset is wrapped', () => {
    const manager = {
        preparePrompt: function preparePrompt() {
            return { identifier: 'e7c1f0a2-house', content: 'Keep replies short.' };
        },
    };
    stubContext(manager, {
        preset: true,
        prompts: [{ identifier: 'e7c1f0a2-house', name: 'House Rules' }],
        presetStored: {
            version: 1,
            profileId: '',
            rules: { 'e7c1f0a2-house': { enabled: true, tag: 'house_rules', template: '', advanced: false } },
        },
    });

    assert.equal(installHook(), true);
    const prepared = manager.preparePrompt();

    assert.equal(prepared.content, '<house_rules>\nKeep replies short.\n</house_rules>');
    uninstallHook();
});

test('a preset rule overrides the profile rule for the same section', () => {
    const manager = {
        preparePrompt: function preparePrompt() {
            return { identifier: 'personaDescription', content: 'I am a bard.' };
        },
    };
    stubContext(manager, {
        preset: true,
        prompts: [{ identifier: 'personaDescription', name: 'Persona' }],
        presetStored: {
            version: 1,
            profileId: '',
            rules: { personaDescription: { enabled: true, tag: 'who_i_am', template: '', advanced: false } },
        },
    });

    assert.equal(installHook(), true);
    const prepared = manager.preparePrompt();

    assert.equal(prepared.content, '<who_i_am>\nI am a bard.\n</who_i_am>');
    uninstallHook();
});

test('hook cleanup leaves a later wrapper owned by another extension intact', () => {
    const original = function preparePrompt() {
        return { identifier: 'personaDescription', content: 'body' };
    };
    const manager = { preparePrompt: original };
    stubContext(manager);

    assert.equal(installHook(), true);
    const laterWrapper = function laterWrapper() {
        return { identifier: 'personaDescription', content: 'later' };
    };
    manager.preparePrompt = laterWrapper;

    uninstallHook();
    assert.equal(manager.preparePrompt, laterWrapper);
});

test('a captured Prompt Tags wrapper becomes inert after deactivation', () => {
    const original = function preparePrompt() {
        return { identifier: 'personaDescription', content: 'body' };
    };
    const manager = { preparePrompt: original };
    stubContext(manager);

    assert.equal(installHook(), true);
    const promptTagsWrapper = manager.preparePrompt;
    const laterWrapper = function laterWrapper(...args) {
        return promptTagsWrapper(...args);
    };
    manager.preparePrompt = laterWrapper;

    setHookActive(false);
    uninstallHook();

    assert.equal(manager.preparePrompt, laterWrapper);
    assert.equal(manager.preparePrompt().content, 'body');
    assert.equal(installHook(), false, 'an inactive lifecycle must not reinstall the hook');
    setHookActive(true);
});
