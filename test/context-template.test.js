import test from 'node:test';
import assert from 'node:assert/strict';

import {
    applyTags,
    getBackup,
    removeTags,
    restore,
    saveAsPreset,
} from '../src/context-template.js';
import { createDefaultRules, MODULE_NAME } from '../src/sections.js';
import { getSettings } from '../src/settings.js';

function stubContext({ story = '{{persona}}', preset = 'Preset A', presets = [] } = {}) {
    const state = {
        story,
        preset,
        presets,
        settingsSaves: 0,
        presetSaves: 0,
        extensionSettings: {},
    };

    const context = {
        extensionSettings: state.extensionSettings,
        powerUserSettings: { context: {} },
        saveSettingsDebounced: () => { state.settingsSaves++; },
        getPresetManager: () => ({
            getSelectedPresetName: () => state.preset,
            getPresetSettings: () => ({ name: state.preset, story_string: state.story }),
            getAllPresets: () => state.presets,
            savePreset: async (name) => {
                state.presetSaves++;
                return { name: `${name} (server)` };
            },
        }),
    };
    Object.defineProperty(context.powerUserSettings.context, 'story_string', {
        get: () => state.story,
        set: value => { state.story = value; },
    });

    globalThis.SillyTavern = { getContext: () => context };
    return state;
}

test('recovery is scoped to the active preset and restores the original baseline exactly', () => {
    const state = stubContext();
    const rules = createDefaultRules();

    const applied = applyTags(rules);
    assert.equal(applied.ok, true);
    const tagged = state.story;

    state.preset = 'Preset B';
    state.story = '{{persona}}';
    const refused = restore(rules);
    assert.equal(refused.ok, false);
    assert.equal(state.story, '{{persona}}');
    assert.equal(getBackup(), null);

    state.preset = 'Preset A';
    state.story = tagged;
    const restored = restore(rules);
    assert.equal(restored.ok, true);
    assert.equal(state.story, '{{persona}}');
    assert.equal(getBackup(), null);
});

test('repeated updates preserve the first baseline and manual edits produce divergence', () => {
    const state = stubContext();
    const rules = createDefaultRules();

    applyTags(rules);
    const baseline = getBackup().baselineStoryString;
    rules.personaDescription.tag = 'person';
    const second = applyTags(rules);
    assert.equal(second.ok, true);
    assert.equal(getBackup().baselineStoryString, baseline);

    state.story += '\nmanual edit';
    const divergent = applyTags(rules);
    assert.equal(divergent.ok, false);
    assert.equal(divergent.diverged, true);

    const removed = removeTags(rules);
    assert.equal(removed.ok, true);
    assert.equal(getBackup(), null);
    assert.equal(state.story.includes('manual edit'), true);
});

test('legacy single-backup data is migrated without crossing presets', () => {
    const state = stubContext({ story: '<persona>\n{{persona}}\n</persona>' });
    state.extensionSettings[MODULE_NAME] = {
        enabled: true,
        activeProfile: 'Default',
        profiles: { Default: { rules: createDefaultRules() } },
        storyStringBackup: { storyString: '{{persona}}', preset: 'Preset A' },
    };
    getSettings();

    state.preset = 'Preset B';
    const refused = restore(createDefaultRules());
    assert.equal(refused.ok, false);
    assert.equal(state.story, '<persona>\n{{persona}}\n</persona>');

    state.preset = 'Preset A';
    const restored = restore(createDefaultRules());
    assert.equal(restored.ok, true);
    assert.equal(state.story, '{{persona}}');
});

test('saveAsPreset refuses host-equivalent collisions before saving and reports server names', async () => {
    const state = stubContext({ presets: ['Existing', 'Café'] });
    const rules = createDefaultRules();

    const collision = await saveAsPreset('cafe', rules);
    assert.equal(collision.code, 'preset-collision');
    assert.equal(collision.suggestedName, 'cafe (2)');
    assert.equal(state.presetSaves, 0);

    const saved = await saveAsPreset('Tagged copy', rules);
    assert.equal(saved.ok, true);
    assert.equal(saved.name, 'Tagged copy (server)');
    assert.equal(state.presetSaves, 1);
});
