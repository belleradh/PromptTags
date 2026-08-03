import test from 'node:test';
import assert from 'node:assert/strict';

import {
    isCommandsRegistered,
    registerCommands,
    setCommandsActive,
} from '../src/commands.js';
import { createProfile, getSettings } from '../src/settings.js';

class Argument {
    constructor(...args) {
        this.args = args;
    }

    static fromProps(props) {
        return props;
    }
}

class NamedArgument extends Argument {}

class EnumValue {
    constructor(value) {
        this.value = value;
    }
}

function stubContext({ parser = null } = {}) {
    const context = {
        extensionSettings: {},
        saveSettingsDebounced() {},
        SlashCommandParser: parser,
        SlashCommand: { fromProps: props => props },
        SlashCommandArgument: Argument,
        SlashCommandNamedArgument: NamedArgument,
        SlashCommandEnumValue: EnumValue,
        ARGUMENT_TYPE: { STRING: 'string', BOOLEAN: 'bool' },
    };
    globalThis.SillyTavern = { getContext: () => context };
    return context;
}

test('command registration can be retried and profile completion stays live', () => {
    stubContext();
    assert.equal(registerCommands(() => {}), false);
    assert.equal(isCommandsRegistered(), false);

    const parser = {
        commands: [],
        failSecondCommand: true,
        addCommandObject(command) {
            if (this.commands.some(existing => existing.name === command.name)) {
                throw new Error(`duplicate command: ${command.name}`);
            }
            if (command.name === 'prompttags-set' && this.failSecondCommand) {
                this.failSecondCommand = false;
                throw new Error('parser rejected the second command');
            }
            this.commands.push(command);
        },
    };
    const context = stubContext({ parser });
    getSettings();
    assert.equal(registerCommands(() => {}), false);
    assert.deepEqual(parser.commands.map(command => command.name), ['prompttags']);

    assert.equal(registerCommands(() => {}), true);
    assert.equal(parser.commands.length, 3);
    assert.equal(registerCommands(() => {}), true);
    assert.equal(parser.commands.length, 3);

    const profileCommand = parser.commands.find(command => command.name === 'prompttags-profile');
    assert.deepEqual(profileCommand.unnamedArgumentList[0].args[6]().map(value => value.value), ['Default']);
    createProfile('Later');
    assert.deepEqual(profileCommand.unnamedArgumentList[0].args[6]().map(value => value.value), ['Default', 'Later']);

    const enableCommand = parser.commands.find(command => command.name === 'prompttags');
    const before = getSettings().enabled;
    assert.match(enableCommand.callback(null, 'invalid'), /Usage/);
    assert.equal(getSettings().enabled, before);
    assert.equal(context.SlashCommandParser, parser);
    setCommandsActive(true);
});
