import { GROUPS, MODULE_NAME, SECTIONS } from './sections.js';
import { isValidTagName } from './wrap.js';
import { applyFix, detectLiveConflicts } from './conflicts.js';
import { applyTags, hasBackup, restore, saveAsPreset } from './context-template.js';
import { describeSkip } from './story-string.js';
import {
    createProfile,
    deleteProfile,
    exportProfiles,
    getEditableRules,
    getSettings,
    importProfiles,
    INHERIT,
    listProfiles,
    renameProfile,
    resolveProfile,
    save,
    setActiveProfile,
    setChatProfile,
    setCharacterProfile,
    setEnabled,
} from './settings.js';

const DRAWER_ID = `${MODULE_NAME}-drawer`;

const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text !== undefined) {
        node.textContent = text;
    }
    return node;
};

const toast = (message, type = 'info') => globalThis.toastr?.[type]?.(message, 'Prompt Tags');

function iconButton(icon, title) {
    const button = el('div', `menu_button fa-solid ${icon} interactable`);
    button.title = title;
    button.tabIndex = 0;
    return button;
}

async function promptForText(header, initial = '') {
    const ctx = SillyTavern.getContext();
    const value = await ctx.callGenericPopup(header, ctx.POPUP_TYPE.INPUT, initial);
    return typeof value === 'string' ? value.trim() : '';
}

/** Rows are rebuilt whenever the active profile changes, so each holds its own refs. */
function buildSectionRow(section, rules, onEdit) {
    const wrapper = el('div', 'promptTags-section');

    const row = el('div', 'promptTags-row');

    const label = el('label', 'checkbox_label promptTags-label');
    const checkbox = el('input');
    checkbox.type = 'checkbox';
    const labelText = el('span', undefined, section.label);
    label.append(checkbox, labelText);

    const tagInput = el('input', 'text_pole promptTags-tag');
    tagInput.type = 'text';
    tagInput.placeholder = section.tag;

    const advancedToggle = iconButton('fa-code', 'Use a custom wrapper template');

    row.append(label, tagInput, advancedToggle);

    const template = el('textarea', 'text_pole textarea_compact promptTags-template');
    template.rows = 3;
    template.placeholder = `<${section.tag}>\n{{content}}\n</${section.tag}>`;
    template.spellcheck = false;

    const hint = el('small', 'promptTags-hint');

    wrapper.append(row, template, hint);

    const sync = () => {
        const rule = rules[section.id];
        checkbox.checked = !!rule.enabled;
        tagInput.value = rule.tag ?? '';
        template.value = rule.template ?? '';
        template.hidden = !rule.advanced;
        tagInput.hidden = !!rule.advanced;
        advancedToggle.classList.toggle('promptTags-active', !!rule.advanced);
        wrapper.classList.toggle('promptTags-disabled', !rule.enabled);

        if (rule.advanced && !template.value.includes('{{content}}')) {
            hint.textContent = 'The template needs {{content}} — this section is left untagged.';
            hint.hidden = false;
        } else if (!rule.advanced && rule.tag && !isValidTagName(rule.tag)) {
            hint.textContent = 'Not a valid tag name — this section is left untagged.';
            hint.hidden = false;
        } else {
            hint.hidden = true;
        }
    };

    checkbox.addEventListener('change', () => {
        rules[section.id].enabled = checkbox.checked;
        onEdit();
        sync();
    });

    tagInput.addEventListener('input', () => {
        rules[section.id].tag = tagInput.value.trim();
        onEdit();
        sync();
    });

    template.addEventListener('input', () => {
        rules[section.id].template = template.value;
        onEdit();
        sync();
    });

    advancedToggle.addEventListener('click', () => {
        const rule = rules[section.id];
        rule.advanced = !rule.advanced;
        if (rule.advanced && !rule.template) {
            rule.template = `<${rule.tag || section.tag}>\n{{content}}\n</${rule.tag || section.tag}>`;
        }
        onEdit();
        sync();
    });

    sync();
    return { wrapper, sync };
}

export function renderSettings() {
    const host = document.getElementById('extensions_settings2') ?? document.getElementById('extensions_settings');
    if (!host || document.getElementById(DRAWER_ID)) {
        return;
    }

    const drawer = el('div', 'inline-drawer');
    drawer.id = DRAWER_ID;

    const toggle = el('div', 'inline-drawer-toggle inline-drawer-header');
    const title = el('b', undefined, 'Prompt Tags');
    const chevron = el('div', 'inline-drawer-icon fa-solid fa-circle-chevron-down down');
    toggle.append(title, chevron);

    const content = el('div', 'inline-drawer-content');
    drawer.append(toggle, content);
    host.append(drawer);

    toggle.addEventListener('click', () => {
        toggle.classList.toggle('open');
        chevron.classList.toggle('down');
        chevron.classList.toggle('up');
        content.classList.toggle('open');
    });

    // --- master switch -------------------------------------------------------------
    const enabledLabel = el('label', 'checkbox_label');
    const enabledBox = el('input');
    enabledBox.type = 'checkbox';
    enabledLabel.append(enabledBox, el('span', undefined, 'Wrap prompt sections in tags'));
    content.append(enabledLabel);

    // --- profile -------------------------------------------------------------------
    content.append(el('label', 'promptTags-heading', 'Profile'));
    const profileRow = el('div', 'flex-container promptTags-controls');
    const profileSelect = el('select', 'text_pole flex1');
    const addButton = iconButton('fa-plus', 'New profile');
    const renameButton = iconButton('fa-pencil', 'Rename profile');
    const deleteButton = iconButton('fa-trash', 'Delete profile');
    const exportButton = iconButton('fa-file-export', 'Export profiles');
    const importButton = iconButton('fa-file-import', 'Import profiles');
    profileRow.append(profileSelect, addButton, renameButton, deleteButton, exportButton, importButton);
    content.append(profileRow);

    // --- scope overrides -----------------------------------------------------------
    const scopeRow = el('div', 'flex-container promptTags-controls');
    const characterBlock = el('div', 'flex1');
    characterBlock.append(el('label', 'promptTags-sublabel', 'This character'));
    const characterSelect = el('select', 'text_pole');
    characterBlock.append(characterSelect);

    const chatBlock = el('div', 'flex1');
    chatBlock.append(el('label', 'promptTags-sublabel', 'This chat'));
    const chatSelect = el('select', 'text_pole');
    chatBlock.append(chatSelect);

    scopeRow.append(characterBlock, chatBlock);
    content.append(scopeRow);

    const activeNote = el('small', 'promptTags-note');
    content.append(activeNote);

    // --- conflicts -----------------------------------------------------------------
    const conflictBox = el('div', 'promptTags-conflicts');
    content.append(conflictBox);

    // --- sections ------------------------------------------------------------------
    const sectionHost = el('div', 'promptTags-sections');
    content.append(sectionHost);

    // --- text completion -----------------------------------------------------------
    content.append(el('hr'));
    content.append(el('label', 'promptTags-heading', 'Text Completion'));
    content.append(el('small', 'promptTags-note', 'Chat Completion is tagged automatically. Text Completion builds its prompt from the context template, so the tags have to be written into it.'));

    const storyRow = el('div', 'flex-container promptTags-controls');
    const applyButton = el('div', 'menu_button interactable', 'Apply to context template');
    const restoreButton = el('div', 'menu_button interactable', 'Restore');
    const presetButton = el('div', 'menu_button interactable', 'Save as new preset');
    storyRow.append(applyButton, restoreButton, presetButton);
    content.append(storyRow);

    const storyStatus = el('small', 'promptTags-note');
    content.append(storyStatus);

    // --- wiring --------------------------------------------------------------------
    let sectionRefs = [];

    const activeProfileForEditing = () => resolveProfile().name;

    const rebuildSections = () => {
        sectionHost.replaceChildren();
        sectionRefs = [];

        const rules = getEditableRules(activeProfileForEditing());
        if (!rules) {
            return;
        }

        for (const group of GROUPS) {
            const members = SECTIONS.filter(section => section.group === group.id);
            if (!members.length) {
                continue;
            }

            sectionHost.append(el('div', 'promptTags-group', group.label));
            for (const section of members) {
                const row = buildSectionRow(section, rules, () => {
                    save();
                    renderConflicts();
                });
                sectionHost.append(row.wrapper);
                sectionRefs.push(row);
            }
        }
    };

    function renderConflicts() {
        const rules = getEditableRules(activeProfileForEditing()) ?? {};
        const conflicts = detectLiveConflicts(rules);
        conflictBox.replaceChildren();

        for (const conflict of conflicts) {
            const item = el('div', 'promptTags-conflict');
            item.append(el('i', 'fa-solid fa-triangle-exclamation'));
            item.append(el('span', undefined, conflict.message));

            if (conflict.fix) {
                const fixButton = el('div', 'menu_button interactable promptTags-fix', 'Reset it');
                fixButton.addEventListener('click', () => {
                    if (applyFix(conflict.fix)) {
                        toast('Reset to the default format.', 'success');
                        renderConflicts();
                    }
                });
                item.append(fixButton);
            }

            conflictBox.append(item);
        }
    }

    function fillProfileSelect(select, { includeInherit }) {
        select.replaceChildren();
        if (includeInherit) {
            const option = el('option', undefined, 'Inherit');
            option.value = INHERIT;
            select.append(option);
        }
        for (const name of listProfiles()) {
            const option = el('option', undefined, name);
            option.value = name;
            select.append(option);
        }
    }

    function refresh() {
        const settings = getSettings();
        const ctx = SillyTavern.getContext();
        const resolved = resolveProfile();

        enabledBox.checked = !!settings.enabled;

        fillProfileSelect(profileSelect, { includeInherit: false });
        profileSelect.value = settings.activeProfile;

        fillProfileSelect(characterSelect, { includeInherit: true });
        fillProfileSelect(chatSelect, { includeInherit: true });

        const character = ctx.characters?.[ctx.characterId];
        characterSelect.value = character?.data?.extensions?.[MODULE_NAME]?.profile ?? INHERIT;
        characterSelect.disabled = !character;
        chatSelect.value = ctx.chatMetadata?.[MODULE_NAME]?.profile ?? INHERIT;
        chatSelect.disabled = !ctx.chatMetadata;

        const scopeText = { chat: 'this chat', character: 'this character', global: 'the global setting' }[resolved.scope];
        activeNote.textContent = `Editing "${resolved.name}" — in force from ${scopeText}.`;

        deleteButton.classList.toggle('disabled', listProfiles().length <= 1);
        restoreButton.classList.toggle('disabled', !hasBackup());
        storyStatus.textContent = hasBackup()
            ? 'A pre-tag copy of the context template is stored and can be restored.'
            : '';

        rebuildSections();
        renderConflicts();
    }

    enabledBox.addEventListener('change', () => {
        setEnabled(enabledBox.checked);
    });

    profileSelect.addEventListener('change', () => {
        setActiveProfile(profileSelect.value);
        refresh();
    });

    addButton.addEventListener('click', async () => {
        const name = await promptForText('Name the new profile', '');
        if (!name) {
            return;
        }
        if (!createProfile(name, getSettings().activeProfile)) {
            toast('That name is already taken.', 'warning');
            return;
        }
        setActiveProfile(name);
        refresh();
    });

    renameButton.addEventListener('click', async () => {
        const current = getSettings().activeProfile;
        const name = await promptForText('Rename this profile', current);
        if (!name || name === current) {
            return;
        }
        if (!renameProfile(current, name)) {
            toast('That name is already taken.', 'warning');
            return;
        }
        refresh();
    });

    deleteButton.addEventListener('click', () => {
        const current = getSettings().activeProfile;
        if (!deleteProfile(current)) {
            toast('The last profile cannot be deleted.', 'warning');
            return;
        }
        toast(`Deleted "${current}".`, 'success');
        refresh();
    });

    exportButton.addEventListener('click', () => {
        const blob = new Blob([exportProfiles()], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = el('a');
        link.href = url;
        link.download = 'prompt-tags-profiles.json';
        link.click();
        URL.revokeObjectURL(url);
    });

    importButton.addEventListener('click', () => {
        const picker = el('input');
        picker.type = 'file';
        picker.accept = 'application/json,.json';
        picker.addEventListener('change', async () => {
            const file = picker.files?.[0];
            if (!file) {
                return;
            }
            const { imported, error } = importProfiles(await file.text());
            if (error) {
                toast(error, 'error');
                return;
            }
            toast(`Imported ${imported.join(', ')}.`, 'success');
            refresh();
        });
        picker.click();
    });

    characterSelect.addEventListener('change', async () => {
        await setCharacterProfile(characterSelect.value);
        refresh();
    });

    chatSelect.addEventListener('change', () => {
        setChatProfile(chatSelect.value);
        refresh();
    });

    applyButton.addEventListener('click', () => {
        const rules = getEditableRules(activeProfileForEditing()) ?? {};
        const result = applyTags(rules);

        if (!result.ok) {
            toast(result.error, 'error');
            return;
        }
        if (!result.changed) {
            toast('The context template already carries these tags.', 'info');
        } else {
            toast(`Tagged ${result.applied.length} section${result.applied.length === 1 ? '' : 's'}.`, 'success');
        }
        if (result.skipped.length) {
            console.info('[Prompt Tags] Skipped while applying to the context template:\n' + result.skipped.map(describeSkip).join('\n'));
        }
        refresh();
    });

    restoreButton.addEventListener('click', () => {
        const rules = getEditableRules(activeProfileForEditing()) ?? {};
        const result = restore(rules);
        if (!result.ok) {
            toast(result.error, 'warning');
            return;
        }
        toast(result.exact ? 'Context template restored.' : 'Removed the tags this profile applies.', 'success');
        refresh();
    });

    presetButton.addEventListener('click', async () => {
        const name = await promptForText('Name the new context preset', '');
        if (!name) {
            return;
        }
        const rules = getEditableRules(activeProfileForEditing()) ?? {};
        const result = await saveAsPreset(name, rules);
        if (!result.ok) {
            toast(result.error, 'error');
            return;
        }
        toast(`Saved "${result.name}".`, 'success');
    });

    refresh();
    return refresh;
}

export function removeSettings() {
    document.getElementById(DRAWER_ID)?.remove();
}
