import test from 'node:test';
import assert from 'node:assert/strict';

import {
    DEFAULT_PERSONALITY_FORMAT,
    DEFAULT_SCENARIO_FORMAT,
    DEFAULT_WI_FORMAT,
    FIX_PERSONALITY_FORMAT,
    FIX_SCENARIO_FORMAT,
    FIX_WI_FORMAT,
    applyFix,
    captureFixTarget,
    detectConflicts,
    detectLiveConflicts,
    undoFix,
} from '../src/conflicts.js';

import { createDefaultRules } from '../src/sections.js';

test('conflict detection only reports enabled overlapping formats', () => {
    const rules = createDefaultRules();
    const conflicts = detectConflicts({
        wiFormat: '<wi>{0}</wi>',
        personalityFormat: DEFAULT_PERSONALITY_FORMAT,
        scenarioFormat: '<scenario>{{scenario}}</scenario>',
        storyString: '# Persona\n{{persona}}',
        rules,
    });

    assert.deepEqual(conflicts.map(conflict => conflict.id), [FIX_WI_FORMAT, FIX_SCENARIO_FORMAT, 'story_string_headers']);
    assert.equal(conflicts[0].currentValue, '<wi>{0}</wi>');
});

test('live conflict fixes retain an exact guarded undo value', () => {
    const state = { saves: 0 };
    const context = {
        chatCompletionSettings: {
            wi_format: '<wi>{0}</wi>',
            personality_format: '<personality>{{personality}}</personality>',
            scenario_format: DEFAULT_SCENARIO_FORMAT,
        },
        powerUserSettings: { context: { story_string: '' } },
        saveSettingsDebounced: () => { state.saves++; },
    };
    globalThis.SillyTavern = { getContext: () => context };

    const rules = createDefaultRules();
    const live = detectLiveConflicts(rules);
    assert.deepEqual(live.map(conflict => conflict.id), [FIX_WI_FORMAT, FIX_PERSONALITY_FORMAT]);

    const worldInfoToken = applyFix(FIX_WI_FORMAT);
    assert.equal(worldInfoToken.fix, FIX_WI_FORMAT);
    assert.equal(worldInfoToken.label, 'World Info Format');
    assert.equal(worldInfoToken.previousValue, '<wi>{0}</wi>');
    assert.equal(worldInfoToken.appliedValue, DEFAULT_WI_FORMAT);
    assert.equal(worldInfoToken.settings, context.chatCompletionSettings);
    assert.equal(context.chatCompletionSettings.wi_format, DEFAULT_WI_FORMAT);
    const personalityToken = applyFix(FIX_PERSONALITY_FORMAT);
    assert.ok(personalityToken);
    assert.equal(context.chatCompletionSettings.personality_format, DEFAULT_PERSONALITY_FORMAT);

    assert.deepEqual(undoFix(worldInfoToken), { ok: true });
    assert.equal(context.chatCompletionSettings.wi_format, '<wi>{0}</wi>');

    context.chatCompletionSettings.personality_format = '<changed>{{personality}}</changed>';
    const refused = undoFix(personalityToken);
    assert.equal(refused.ok, false);
    assert.match(refused.error, /changed after the reset/);
    assert.equal(context.chatCompletionSettings.personality_format, '<changed>{{personality}}</changed>');
    assert.equal(state.saves, 3);
});

test('conflict fixes and undo refuse a different active preset', () => {
    let preset = 'Preset A';
    const context = {
        mainApi: 'openai',
        chatCompletionSettings: { wi_format: '<a>{0}</a>' },
        getPresetManager: () => ({ getSelectedPresetName: () => preset }),
        saveSettingsDebounced: () => {},
    };
    globalThis.SillyTavern = { getContext: () => context };

    const target = captureFixTarget(FIX_WI_FORMAT);
    preset = 'Preset B';
    context.chatCompletionSettings = { wi_format: '<b>{0}</b>' };
    assert.equal(applyFix(FIX_WI_FORMAT, target), false);
    assert.equal(context.chatCompletionSettings.wi_format, '<b>{0}</b>');

    preset = 'Preset A';
    context.chatCompletionSettings = target.settings;
    const token = applyFix(FIX_WI_FORMAT, target);
    assert.ok(token);

    preset = 'Preset B';
    context.chatCompletionSettings = { wi_format: DEFAULT_WI_FORMAT };
    const refused = undoFix(token);
    assert.equal(refused.ok, false);
    assert.match(refused.error, /different preset/);
    assert.equal(context.chatCompletionSettings.wi_format, DEFAULT_WI_FORMAT);
});
