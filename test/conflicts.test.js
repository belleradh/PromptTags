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
    detectConflicts,
    detectLiveConflicts,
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
});

test('live conflict fixes update host settings and persist them', () => {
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

    assert.equal(applyFix(FIX_WI_FORMAT), true);
    assert.equal(context.chatCompletionSettings.wi_format, DEFAULT_WI_FORMAT);
    assert.equal(applyFix(FIX_PERSONALITY_FORMAT), true);
    assert.equal(context.chatCompletionSettings.personality_format, DEFAULT_PERSONALITY_FORMAT);
    assert.equal(state.saves, 2);
});
