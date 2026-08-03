import test from 'node:test';
import assert from 'node:assert/strict';

import {
    applyTagsToStoryString,
    SKIP_ALREADY_TAGGED,
    SKIP_MULTIPLE,
    SKIP_NOT_REFERENCED,
    stripTagsFromStoryString,
} from '../src/story-string.js';
import { createDefaultRules } from '../src/sections.js';

// The story string shipped in default/content/presets/context/Default.json.
const DEFAULT_STORY_STRING = '{{#if anchorBefore}}{{anchorBefore}}\n{{/if}}{{#if system}}{{system}}\n{{/if}}{{#if wiBefore}}{{wiBefore}}\n{{/if}}{{#if description}}{{description}}\n{{/if}}{{#if personality}}{{personality}}\n{{/if}}{{#if scenario}}{{scenario}}\n{{/if}}{{#if wiAfter}}{{wiAfter}}\n{{/if}}{{#if persona}}{{persona}}\n{{/if}}{{#if anchorAfter}}{{anchorAfter}}\n{{/if}}{{trim}}';

test('wraps each default section inside its existing {{#if}} guard', () => {
    const result = applyTagsToStoryString(DEFAULT_STORY_STRING, createDefaultRules());

    assert.ok(result.changed);
    assert.ok(result.storyString.includes('{{#if wiBefore}}<world_info>\n{{wiBefore}}\n</world_info>\n{{/if}}'));
    assert.ok(result.storyString.includes('{{#if description}}<character_description>\n{{description}}\n</character_description>\n{{/if}}'));
    assert.ok(result.storyString.includes('{{#if persona}}<persona>\n{{persona}}\n</persona>\n{{/if}}'));

    const applied = result.applied.map(entry => entry.id).sort();
    assert.deepEqual(applied, [
        'charDescription',
        'charPersonality',
        'personaDescription',
        'scenario',
        'worldInfoAfter',
        'worldInfoBefore',
    ]);
});

test('the {{#if}} guards survive, so empty sections still render nothing', () => {
    const result = applyTagsToStoryString(DEFAULT_STORY_STRING, createDefaultRules());
    for (const guard of ['{{#if wiBefore}}', '{{#if description}}', '{{#if persona}}', '{{#if scenario}}']) {
        assert.ok(result.storyString.includes(guard), `${guard} was destroyed`);
    }
    assert.equal((result.storyString.match(/\{\{\/if\}\}/g) ?? []).length, 9);
});

test('never rewrites a {{#if var}} guard into a tag', () => {
    const result = applyTagsToStoryString('{{#if persona}}{{persona}}{{/if}}', createDefaultRules());
    assert.equal(result.storyString, '{{#if persona}}<persona>\n{{persona}}\n</persona>{{/if}}');
});

test('similarly named variables are not confused', () => {
    // `persona` must not match inside `{{personality}}`.
    const rules = { ...createDefaultRules() };
    const result = applyTagsToStoryString('{{personality}} {{persona}}', rules);
    assert.ok(result.storyString.includes('<character_personality>\n{{personality}}\n</character_personality>'));
    assert.ok(result.storyString.includes('<persona>\n{{persona}}\n</persona>'));
});

test('applying twice is idempotent', () => {
    const rules = createDefaultRules();
    const once = applyTagsToStoryString(DEFAULT_STORY_STRING, rules);
    const twice = applyTagsToStoryString(once.storyString, rules);

    assert.equal(twice.storyString, once.storyString);
    assert.equal(twice.changed, false);
    assert.ok(twice.skipped.every(entry => entry.reason === SKIP_ALREADY_TAGGED));
});

test('a variable used more than once is refused rather than duplicated', () => {
    const rules = createDefaultRules();
    const result = applyTagsToStoryString('{{persona}} ... {{persona}}', rules);

    const skip = result.skipped.find(entry => entry.id === 'personaDescription');
    assert.equal(skip.reason, SKIP_MULTIPLE);
    assert.equal(skip.count, 2);
    assert.ok(!result.storyString.includes('<persona>'));
});

test('reports variables the template never references', () => {
    const result = applyTagsToStoryString('{{description}}', createDefaultRules());
    const missing = result.skipped.filter(entry => entry.reason === SKIP_NOT_REFERENCED).map(entry => entry.id).sort();
    assert.deepEqual(missing, ['charPersonality', 'personaDescription', 'scenario', 'worldInfoAfter', 'worldInfoBefore']);
});

test('tolerates whitespace inside the braces', () => {
    const result = applyTagsToStoryString('{{ persona }}', createDefaultRules());
    assert.ok(result.storyString.includes('<persona>\n{{persona}}\n</persona>'));
});

test('stripping restores the original template', () => {
    const rules = createDefaultRules();
    const tagged = applyTagsToStoryString(DEFAULT_STORY_STRING, rules);
    const stripped = stripTagsFromStoryString(tagged.storyString, rules);

    assert.equal(stripped.storyString, DEFAULT_STORY_STRING);
    assert.ok(stripped.changed);
});

test('disabled sections are left out entirely', () => {
    const rules = createDefaultRules();
    rules.personaDescription.enabled = false;

    const result = applyTagsToStoryString(DEFAULT_STORY_STRING, rules);
    assert.ok(!result.storyString.includes('<persona>'));
    assert.ok(result.storyString.includes('{{#if persona}}{{persona}}'));
});
