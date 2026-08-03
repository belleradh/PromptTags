import test from 'node:test';
import assert from 'node:assert/strict';

test('side-effect entry points load without a browser during unit tests', async () => {
    const ui = await import('../src/ui.js');
    const entry = await import('../index.js');

    assert.equal(typeof ui.renderSettings, 'function');
    assert.equal(typeof ui.removeSettings, 'function');
    assert.equal(typeof entry.init, 'function');
    assert.equal(typeof entry.deactivate, 'function');
});
