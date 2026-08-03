import { getSection, SECTION_IDS } from './sections.js';
import { isValidTagName } from './wrap.js';
import {
    getEditableRules,
    getSettings,
    isEnabled,
    listProfiles,
    resolveProfile,
    save,
    setActiveProfile,
    setEnabled,
} from './settings.js';

const COMMAND_ENABLE = 'prompttags';
const COMMAND_SET = 'prompttags-set';
const COMMAND_PROFILE = 'prompttags-profile';

let onChange = () => {};

export function registerCommands(refresh) {
    onChange = typeof refresh === 'function' ? refresh : () => {};

    const ctx = SillyTavern.getContext();
    const { SlashCommandParser, SlashCommand, SlashCommandArgument, SlashCommandNamedArgument, ARGUMENT_TYPE } = ctx;

    if (!SlashCommandParser || !SlashCommand) {
        console.warn('[Prompt Tags] Slash command API unavailable; commands not registered.');
        return;
    }

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: COMMAND_ENABLE,
        callback: (_named, unnamed) => {
            const argument = String(unnamed ?? '').trim().toLowerCase();

            if (argument === 'on') {
                setEnabled(true);
            } else if (argument === 'off') {
                setEnabled(false);
            } else if (argument === 'toggle' || argument === '') {
                setEnabled(!isEnabled());
            } else {
                return String(isEnabled());
            }

            onChange();
            return String(isEnabled());
        },
        unnamedArgumentList: [
            new SlashCommandArgument('on, off or toggle', [ARGUMENT_TYPE.STRING], false, false, 'toggle', ['on', 'off', 'toggle']),
        ],
        returns: 'whether tagging is now enabled',
        helpString: 'Turns prompt section tagging on or off. With no argument, toggles it.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: COMMAND_SET,
        callback: (named) => {
            const settings = getSettings();
            const rules = getEditableRules(settings.activeProfile);
            const id = String(named?.section ?? '').trim();

            if (!rules || !SECTION_IDS.includes(id)) {
                return `Unknown section: ${id}`;
            }

            if (named?.tag !== undefined) {
                const tag = String(named.tag).trim();
                if (!isValidTagName(tag)) {
                    return `Invalid tag name: ${tag}`;
                }
                rules[id].tag = tag;
                rules[id].advanced = false;
            }

            if (named?.enabled !== undefined) {
                rules[id].enabled = String(named.enabled).toLowerCase() === 'true';
            }

            save();
            onChange();
            return `${getSection(id).label}: ${rules[id].enabled ? rules[id].tag : 'disabled'}`;
        },
        namedArgumentList: [
            SlashCommandNamedArgument.fromProps({
                name: 'section',
                description: 'section identifier',
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: true,
                enumList: SECTION_IDS,
            }),
            SlashCommandNamedArgument.fromProps({
                name: 'tag',
                description: 'XML tag name to wrap the section in',
                typeList: [ARGUMENT_TYPE.STRING],
            }),
            SlashCommandNamedArgument.fromProps({
                name: 'enabled',
                description: 'whether the section is tagged',
                typeList: [ARGUMENT_TYPE.BOOLEAN],
            }),
        ],
        returns: 'the new state of the section',
        helpString: 'Sets the tag name and/or enabled state of one section in the active profile.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: COMMAND_PROFILE,
        callback: (_named, unnamed) => {
            const name = String(unnamed ?? '').trim();
            if (!name) {
                return resolveProfile().name;
            }
            if (!setActiveProfile(name)) {
                return `No such profile: ${name}`;
            }
            onChange();
            return resolveProfile().name;
        },
        unnamedArgumentList: [
            new SlashCommandArgument('profile name', [ARGUMENT_TYPE.STRING], false, false, '', listProfiles()),
        ],
        returns: 'the profile now in force',
        helpString: 'Switches the global tag profile. With no argument, reports the profile currently in force.',
    }));
}
