import test from 'node:test';
import assert from 'node:assert/strict';

import { applyWrap, buildTemplate, isAlreadyWrapped, isValidTagName, resolveTemplate } from '../src/wrap.js';
import { createDefaultRules, isPerMessageIdentifier, SECTIONS } from '../src/sections.js';

const simple = tag => ({ enabled: true, tag, template: '', advanced: false });

test('wraps content in the configured tag', () => {
    assert.equal(applyWrap('A dragon.', simple('world_info')), '<world_info>\nA dragon.\n</world_info>');
});

test('leaves blank content alone so no empty tag pair is emitted', () => {
    assert.equal(applyWrap('', simple('persona')), '');
    assert.equal(applyWrap('   \n  ', simple('persona')), '   \n  ');
});

test('does nothing when the rule is disabled', () => {
    assert.equal(applyWrap('body', { ...simple('persona'), enabled: false }), 'body');
});

test('rejects an invalid tag name rather than emitting broken markup', () => {
    assert.equal(applyWrap('body', simple('not a tag')), 'body');
    assert.equal(applyWrap('body', simple('')), 'body');
    assert.ok(isValidTagName('world_info'));
    assert.ok(isValidTagName('char-desc.v2'));
    assert.ok(!isValidTagName('2bad'));
    assert.ok(!isValidTagName('has space'));
});

test('re-applying the same rule is a no-op', () => {
    const once = applyWrap('body', simple('scenario'));
    assert.equal(applyWrap(once, simple('scenario')), once);
});

test('advanced template uses the content placeholder', () => {
    const rule = { enabled: true, advanced: true, template: '<world_info source="lorebook">\n{{content}}\n</world_info>' };
    assert.equal(applyWrap('Lore.', rule), '<world_info source="lorebook">\nLore.\n</world_info>');
});

test('advanced template without the placeholder is refused, not silently dropped', () => {
    const rule = { enabled: true, advanced: true, template: '<world_info></world_info>' };
    assert.equal(applyWrap('Lore.', rule), 'Lore.');
});

test('macros run over the wrapper only, never over the body', () => {
    const substitute = text => text.replaceAll('{{char}}', 'Aria');
    const rule = { enabled: true, advanced: true, template: '<about name="{{char}}">\n{{content}}\n</about>' };
    const body = 'Literally {{char}} stays untouched.';

    assert.equal(
        applyWrap(body, rule, { substitute }),
        '<about name="Aria">\nLiterally {{char}} stays untouched.\n</about>',
    );
});

test('isAlreadyWrapped only matches its own wrapper', () => {
    const template = buildTemplate('persona');
    assert.ok(isAlreadyWrapped('<persona>\nx\n</persona>', template));
    assert.ok(!isAlreadyWrapped('<other>\nx\n</other>', template));
});

test('resolveTemplate returns null for unusable rules', () => {
    assert.equal(resolveTemplate({ enabled: false, tag: 'x' }), null);
    assert.equal(resolveTemplate({ enabled: true, tag: '!' }), null);
    assert.equal(resolveTemplate({ enabled: true, advanced: true, template: 'no placeholder' }), null);
    assert.equal(resolveTemplate({ enabled: true, tag: 'x' }), '<x>\n{{content}}\n</x>');
});

test('per-message identifiers are excluded from block wrapping', () => {
    assert.ok(isPerMessageIdentifier('chatHistory-12'));
    assert.ok(isPerMessageIdentifier('dialogueExamples 0-1'));
    assert.ok(isPerMessageIdentifier('toolCall-abc'));
    assert.ok(!isPerMessageIdentifier('charDescription'));
    assert.ok(!isPerMessageIdentifier('worldInfoBefore'));
});

test('default rules cover every section and enable exactly the character/world set', () => {
    const rules = createDefaultRules();
    assert.equal(Object.keys(rules).length, SECTIONS.length);

    const enabled = Object.entries(rules).filter(([, rule]) => rule.enabled).map(([id]) => id).sort();
    assert.deepEqual(enabled, [
        'charDescription',
        'charPersonality',
        'personaDescription',
        'scenario',
        'worldInfoAfter',
        'worldInfoBefore',
    ]);
});

test('every shipped default tag name is valid', () => {
    for (const section of SECTIONS) {
        assert.ok(isValidTagName(section.tag), `${section.id} has an invalid default tag`);
    }
});
