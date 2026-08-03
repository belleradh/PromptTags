import test from 'node:test';
import assert from 'node:assert/strict';

import { installHook, uninstallHook } from '../src/hook.js';

function stubContext(promptManager) {
    const context = {
        promptManager,
        extensionSettings: {},
        saveSettingsDebounced() {},
        substituteParams: value => value,
    };
    globalThis.SillyTavern = { getContext: () => context };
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
