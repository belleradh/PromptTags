import test from 'node:test';
import assert from 'node:assert/strict';

import { MODULE_NAME } from '../src/sections.js';

/** Minimal stand-in for the pieces of getContext() that settings.js touches. */
function stubContext() {
    const state = {
        extensionSettings: {},
        chatMetadata: {},
        characters: [{ data: { extensions: {} } }],
        characterId: 0,
        saves: 0,
        metadataSaves: 0,
    };

    globalThis.SillyTavern = {
        getContext: () => ({
            extensionSettings: state.extensionSettings,
            chatMetadata: state.chatMetadata,
            characters: state.characters,
            characterId: state.characterId,
            saveSettingsDebounced: () => { state.saves++; },
            saveMetadataDebounced: () => { state.metadataSaves++; },
            writeExtensionField: async (id, key, value) => {
                state.characters[id].data.extensions[key] = value;
            },
        }),
    };

    return state;
}

// settings.js reads the global lazily, so a fresh import per test is not required — but the
// module keeps no state of its own, so resetting the stub between tests is enough.
const settings = await import('../src/settings.js');

test('seeds a Default profile with the shipped rules', () => {
    stubContext();
    const stored = settings.getSettings();

    assert.equal(stored.activeProfile, 'Default');
    assert.deepEqual(settings.listProfiles(), ['Default']);
    assert.equal(stored.profiles.Default.rules.charDescription.tag, 'character_description');
    assert.equal(stored.enabled, true);
});

test('getEditableRules preserves object identity so UI edits are not lost', () => {
    stubContext();
    const first = settings.getEditableRules('Default');
    first.charDescription.tag = 'edited';

    const second = settings.getEditableRules('Default');
    assert.equal(second, first, 'the rules container was replaced');
    assert.equal(second.charDescription.tag, 'edited');
    assert.equal(settings.getActiveRules().charDescription.tag, 'edited');
});

test('heals a profile that predates a newly added section', () => {
    const state = stubContext();
    state.extensionSettings[MODULE_NAME] = {
        enabled: true,
        activeProfile: 'Old',
        profiles: { Old: { rules: { charDescription: { enabled: true, tag: 'desc' } } } },
        storyStringBackup: null,
    };

    const rules = settings.getEditableRules('Old');
    assert.equal(rules.charDescription.tag, 'desc');
    assert.equal(rules.charDescription.template, '');
    assert.equal(rules.worldInfoBefore.tag, 'world_info', 'missing section was not filled in');
});

test('chat scope beats character scope beats the global profile', async () => {
    const state = stubContext();
    settings.getSettings();
    settings.createProfile('CharOnly');
    settings.createProfile('ChatOnly');

    assert.deepEqual(settings.resolveProfile(), { name: 'Default', scope: 'global' });

    await settings.setCharacterProfile('CharOnly');
    assert.deepEqual(settings.resolveProfile(), { name: 'CharOnly', scope: 'character' });

    settings.setChatProfile('ChatOnly');
    assert.deepEqual(settings.resolveProfile(), { name: 'ChatOnly', scope: 'chat' });

    settings.setChatProfile('');
    assert.deepEqual(settings.resolveProfile(), { name: 'CharOnly', scope: 'character' });

    await settings.setCharacterProfile('');
    assert.deepEqual(settings.resolveProfile(), { name: 'Default', scope: 'global' });
    assert.ok(state.metadataSaves > 0);
});

test('an override naming a deleted profile falls through instead of breaking', () => {
    stubContext();
    settings.getSettings();
    settings.createProfile('Temp');
    settings.setChatProfile('Temp');
    assert.equal(settings.resolveProfile().name, 'Temp');

    settings.deleteProfile('Temp');
    assert.equal(settings.resolveProfile().name, 'Default');
});

test('the last profile cannot be deleted', () => {
    stubContext();
    settings.getSettings();
    assert.equal(settings.deleteProfile('Default'), false);
    assert.deepEqual(settings.listProfiles(), ['Default']);
});

test('renaming carries the active selection across', () => {
    stubContext();
    settings.getSettings();
    assert.ok(settings.renameProfile('Default', 'Renamed'));
    assert.equal(settings.getSettings().activeProfile, 'Renamed');
    assert.ok(!settings.renameProfile('Renamed', 'Renamed'));
});

test('export and import round-trips without overwriting existing profiles', () => {
    stubContext();
    settings.getSettings();
    settings.getEditableRules('Default').charDescription.tag = 'roundtrip';

    const exported = settings.exportProfiles();
    const { imported, error } = settings.importProfiles(exported);

    assert.equal(error, null);
    assert.deepEqual(imported, ['Default (2)']);
    assert.equal(settings.getSettings().profiles['Default (2)'].rules.charDescription.tag, 'roundtrip');
    assert.equal(settings.getSettings().profiles.Default.rules.charDescription.tag, 'roundtrip');
});

test('rejects files that are not a Prompt Tags export', () => {
    stubContext();
    settings.getSettings();

    assert.match(settings.importProfiles('not json').error, /valid JSON/);
    assert.match(settings.importProfiles('{"format":"something-else"}').error, /not a Prompt Tags export/);
});
