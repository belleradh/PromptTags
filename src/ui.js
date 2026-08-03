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
const CONTENT_ID = `${MODULE_NAME}-content`;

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

function actionButton(label, icon, className = '') {
    const button = el('button', `menu_button interactable promptTags-button ${className}`.trim());
    button.type = 'button';

    if (icon) {
        const iconNode = el('i', `fa-solid ${icon}`);
        iconNode.setAttribute('aria-hidden', 'true');
        button.append(iconNode);
    }

    button.append(el('span', 'promptTags-button-label', label));
    return button;
}

async function promptForText(header, initial = '') {
    const ctx = SillyTavern.getContext();
    const value = await ctx.callGenericPopup(header, ctx.POPUP_TYPE.INPUT, initial);
    return typeof value === 'string' ? value.trim() : '';
}

async function confirmAction(message) {
    const ctx = SillyTavern.getContext();

    if (ctx.Popup?.show?.confirm) {
        const result = await ctx.Popup.show.confirm('Delete profile', message);
        return result === ctx.POPUP_RESULT?.AFFIRMATIVE;
    }

    const result = await ctx.callGenericPopup(message, ctx.POPUP_TYPE.CONFIRM);
    return result === true || result === 1 || result === ctx.POPUP_RESULT?.AFFIRMATIVE;
}

/** Rows are rebuilt whenever the edited profile changes, so each holds its own refs. */
function buildSectionRow(section, rules, onEdit) {
    const wrapper = el('div', 'promptTags-section');
    const row = el('div', 'promptTags-row');

    const checkboxLabel = el('label', 'checkbox_label promptTags-section-toggle');
    const checkbox = el('input');
    checkbox.type = 'checkbox';
    checkboxLabel.append(checkbox, el('span', undefined, section.label));

    const tagField = el('div', 'promptTags-field promptTags-tag-field');
    const tagInputId = `${MODULE_NAME}-${section.id}-tag`;
    const tagLabel = el('label', 'promptTags-field-label', 'Tag name');
    tagLabel.htmlFor = tagInputId;
    const tagInput = el('input', 'text_pole promptTags-tag');
    tagInput.id = tagInputId;
    tagInput.type = 'text';
    tagInput.autocomplete = 'off';
    tagInput.placeholder = section.tag;
    tagField.append(tagLabel, tagInput);

    const advancedToggle = actionButton('Custom wrapper', 'fa-code', 'promptTags-wrapper-toggle');
    advancedToggle.setAttribute('aria-pressed', 'false');

    row.append(checkboxLabel, tagField, advancedToggle);

    const templateField = el('div', 'promptTags-field promptTags-template-field');
    const templateId = `${MODULE_NAME}-${section.id}-template`;
    const templateLabel = el('label', 'promptTags-field-label', 'Wrapper template');
    templateLabel.htmlFor = templateId;
    const template = el('textarea', 'text_pole textarea_compact promptTags-template');
    template.id = templateId;
    template.rows = 4;
    template.placeholder = `<${section.tag}>\n{{content}}\n</${section.tag}>`;
    template.spellcheck = false;
    templateField.append(templateLabel, template);

    const hint = el('small', 'promptTags-hint');
    hint.id = `${MODULE_NAME}-${section.id}-hint`;
    hint.setAttribute('aria-live', 'polite');
    tagInput.setAttribute('aria-describedby', hint.id);
    template.setAttribute('aria-describedby', hint.id);

    wrapper.append(row, templateField, hint);

    const sync = () => {
        const rule = rules[section.id];
        const hasTemplateError = !!rule.enabled && rule.advanced && !template.value.includes('{{content}}');
        const hasTagError = !!rule.enabled && !rule.advanced && !isValidTagName(rule.tag);

        checkbox.checked = !!rule.enabled;
        tagInput.value = rule.tag ?? '';
        template.value = rule.template ?? '';
        templateField.hidden = !rule.advanced;
        tagField.hidden = !!rule.advanced;
        advancedToggle.classList.toggle('promptTags-active', !!rule.advanced);
        advancedToggle.setAttribute('aria-pressed', String(!!rule.advanced));
        advancedToggle.querySelector('.promptTags-button-label').textContent = rule.advanced
            ? 'Use tag name'
            : 'Custom wrapper';
        wrapper.classList.toggle('promptTags-disabled', !rule.enabled);

        tagInput.setAttribute('aria-invalid', String(hasTagError));
        template.setAttribute('aria-invalid', String(hasTemplateError));

        if (hasTemplateError) {
            hint.textContent = 'Add {{content}} to the wrapper. Until then, this section will not be tagged.';
            hint.hidden = false;
        } else if (hasTagError) {
            hint.textContent = 'Enter a valid XML tag name. Until then, this section will not be tagged.';
            hint.hidden = false;
        } else {
            hint.textContent = '';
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
        (rule.advanced ? template : tagInput).focus();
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

    const toggle = el('button', 'inline-drawer-toggle inline-drawer-header promptTags-drawer-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', CONTENT_ID);
    const title = el('b', undefined, 'Prompt Tags');
    const chevron = el('span', 'inline-drawer-icon fa-solid fa-circle-chevron-down down');
    chevron.setAttribute('aria-hidden', 'true');
    toggle.append(title, chevron);

    const content = el('div', 'inline-drawer-content promptTags-content');
    content.id = CONTENT_ID;
    content.hidden = true;
    drawer.append(toggle, content);
    host.append(drawer);

    toggle.addEventListener('click', () => {
        const open = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.setAttribute('aria-expanded', String(open));
        chevron.classList.toggle('down', !open);
        chevron.classList.toggle('up', open);
        content.classList.toggle('open', open);
        content.hidden = !open;
    });

    content.append(el('p', 'promptTags-intro', 'Add clear boundaries around the parts of your prompt. Changes to profiles save automatically.'));

    // Master switch
    const enabledLabel = el('label', 'checkbox_label promptTags-master');
    const enabledBox = el('input');
    enabledBox.type = 'checkbox';
    const enabledText = el('span');
    enabledText.append(el('strong', undefined, 'Enable prompt tags'));
    enabledText.append(el('small', 'promptTags-note', 'Turn all wrapping on or off without changing your profiles.'));
    enabledLabel.append(enabledBox, enabledText);
    content.append(enabledLabel);

    // Profile editor
    const profileSection = el('section', 'promptTags-panel-section');
    profileSection.append(el('h3', 'promptTags-heading', 'Profiles'));
    profileSection.append(el('p', 'promptTags-note', 'Choose a profile to edit, then decide where SillyBunny should use it.'));

    const editorRow = el('div', 'promptTags-editor-row');
    const editorField = el('div', 'promptTags-field promptTags-editor-field');
    const editorLabel = el('label', 'promptTags-field-label', 'Edit profile');
    editorLabel.htmlFor = `${MODULE_NAME}-editor-profile`;
    const editorSelect = el('select', 'text_pole');
    editorSelect.id = `${MODULE_NAME}-editor-profile`;
    editorField.append(editorLabel, editorSelect);

    const profileActions = el('div', 'promptTags-actions promptTags-profile-actions');
    const addButton = actionButton('New', 'fa-plus');
    const renameButton = actionButton('Rename', 'fa-pencil');
    const deleteButton = actionButton('Delete', 'fa-trash');
    const exportButton = actionButton('Export', 'fa-file-export');
    const importButton = actionButton('Import', 'fa-file-import');
    profileActions.append(addButton, renameButton, deleteButton, exportButton, importButton);
    editorRow.append(editorField, profileActions);
    profileSection.append(editorRow);

    const assignmentGrid = el('div', 'promptTags-assignment-grid');
    const createAssignment = (labelText, id) => {
        const field = el('div', 'promptTags-field');
        const label = el('label', 'promptTags-field-label', labelText);
        label.htmlFor = id;
        const select = el('select', 'text_pole');
        select.id = id;
        field.append(label, select);
        assignmentGrid.append(field);
        return select;
    };
    const defaultSelect = createAssignment('Default profile', `${MODULE_NAME}-default-profile`);
    const characterSelect = createAssignment('This character', `${MODULE_NAME}-character-profile`);
    const chatSelect = createAssignment('This chat', `${MODULE_NAME}-chat-profile`);
    profileSection.append(assignmentGrid);

    const activeNote = el('p', 'promptTags-status');
    activeNote.setAttribute('aria-live', 'polite');
    profileSection.append(activeNote);
    content.append(profileSection);

    // Conflicts
    const conflictBox = el('div', 'promptTags-conflicts');
    conflictBox.setAttribute('aria-live', 'polite');
    content.append(conflictBox);

    // Sections
    const rulesSection = el('section', 'promptTags-panel-section');
    const sectionHeading = el('div', 'promptTags-section-heading');
    const sectionTitle = el('h3', 'promptTags-heading');
    const sectionSaveNote = el('small', 'promptTags-note', 'Changes save automatically.');
    sectionHeading.append(sectionTitle, sectionSaveNote);
    rulesSection.append(sectionHeading);
    const sectionHost = el('div', 'promptTags-sections');
    rulesSection.append(sectionHost);
    content.append(rulesSection);

    // Text Completion
    const textSection = el('section', 'promptTags-panel-section promptTags-text-completion');
    textSection.append(el('h3', 'promptTags-heading', 'Text Completion'));
    textSection.append(el('p', 'promptTags-note', 'Chat Completion applies tags automatically. For Text Completion, save a tagged copy or update the active context template.'));

    const storyRow = el('div', 'promptTags-actions promptTags-story-actions');
    const presetButton = actionButton('Save tagged copy', 'fa-copy');
    const applyButton = actionButton('Update current template', 'fa-pen-to-square');
    const restoreButton = actionButton('Restore previous template', 'fa-rotate-left');
    storyRow.append(presetButton, applyButton, restoreButton);
    textSection.append(storyRow);

    const storyStatus = el('small', 'promptTags-note promptTags-story-status');
    storyStatus.setAttribute('aria-live', 'polite');
    textSection.append(storyStatus);
    content.append(textSection);

    // Wiring
    let editingProfile = resolveProfile().name;
    let sectionRefs = [];
    let groupRefs = [];

    const ensureEditingProfile = () => {
        if (!listProfiles().includes(editingProfile)) {
            editingProfile = resolveProfile().name;
        }
    };

    const updateGroupCounts = () => {
        const rules = getEditableRules(editingProfile) ?? {};
        for (const { count, members } of groupRefs) {
            const enabled = members.filter(section => rules[section.id]?.enabled).length;
            count.textContent = `${enabled} of ${members.length} on`;
        }
    };

    const rebuildSections = () => {
        sectionHost.replaceChildren();
        sectionRefs = [];
        groupRefs = [];

        const rules = getEditableRules(editingProfile);
        if (!rules) {
            return;
        }

        sectionTitle.textContent = `Sections in “${editingProfile}”`;

        for (const group of GROUPS) {
            const members = SECTIONS.filter(section => section.group === group.id);
            if (!members.length) {
                continue;
            }

            const details = el('details', 'promptTags-group');
            details.open = group.id === 'character';
            const summary = el('summary', 'promptTags-group-summary');
            const groupLabel = el('span', 'promptTags-group-label', group.label);
            const count = el('span', 'promptTags-group-count');
            summary.append(groupLabel, count);
            details.append(summary);

            const groupBody = el('div', 'promptTags-group-body');
            for (const section of members) {
                const row = buildSectionRow(section, rules, () => {
                    save();
                    updateGroupCounts();
                    renderConflicts();
                });
                groupBody.append(row.wrapper);
                sectionRefs.push(row);
            }
            details.append(groupBody);
            sectionHost.append(details);
            groupRefs.push({ count, members });
        }

        updateGroupCounts();
    };

    function renderConflicts() {
        const rules = getEditableRules(editingProfile) ?? {};
        const conflicts = detectLiveConflicts(rules);
        conflictBox.replaceChildren();

        for (const conflict of conflicts) {
            const item = el('div', 'promptTags-conflict');
            const icon = el('i', 'fa-solid fa-triangle-exclamation');
            icon.setAttribute('aria-hidden', 'true');
            item.append(icon, el('span', undefined, conflict.message));

            if (conflict.fix) {
                const fixButton = actionButton('Reset format', undefined, 'promptTags-fix');
                fixButton.addEventListener('click', () => {
                    if (applyFix(conflict.fix)) {
                        toast('Reset the overlapping format.', 'success');
                        renderConflicts();
                    }
                });
                item.append(fixButton);
            }

            conflictBox.append(item);
        }
    }

    function fillProfileSelect(select, { includeInherit = false } = {}) {
        select.replaceChildren();
        if (includeInherit) {
            const option = el('option', undefined, 'Use inherited profile');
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
        ensureEditingProfile();
        const settings = getSettings();
        const ctx = SillyTavern.getContext();
        const resolved = resolveProfile();

        enabledBox.checked = !!settings.enabled;

        fillProfileSelect(editorSelect);
        editorSelect.value = editingProfile;

        fillProfileSelect(defaultSelect);
        defaultSelect.value = settings.activeProfile;

        fillProfileSelect(characterSelect, { includeInherit: true });
        fillProfileSelect(chatSelect, { includeInherit: true });

        const character = ctx.characters?.[ctx.characterId];
        characterSelect.value = character?.data?.extensions?.[MODULE_NAME]?.profile ?? INHERIT;
        characterSelect.disabled = !character;
        chatSelect.value = ctx.chatMetadata?.[MODULE_NAME]?.profile ?? INHERIT;
        chatSelect.disabled = !ctx.chatMetadata;

        const statusText = {
            chat: `Using “${resolved.name}” for this chat through a chat override.`,
            character: `Using “${resolved.name}” through this character's override.`,
            global: `Using “${resolved.name}” as the default profile.`,
        }[resolved.scope];
        activeNote.textContent = editingProfile === resolved.name
            ? statusText
            : `${statusText} Editing “${editingProfile}”.`;

        deleteButton.disabled = listProfiles().length <= 1;
        restoreButton.disabled = !hasBackup();
        storyStatus.textContent = hasBackup()
            ? 'The previous context template is available to restore.'
            : 'No previous context template is stored.';

        rebuildSections();
        renderConflicts();
    }

    enabledBox.addEventListener('change', () => {
        setEnabled(enabledBox.checked);
    });

    editorSelect.addEventListener('change', () => {
        editingProfile = editorSelect.value;
        refresh();
    });

    defaultSelect.addEventListener('change', () => {
        setActiveProfile(defaultSelect.value);
        editingProfile = defaultSelect.value;
        refresh();
    });

    addButton.addEventListener('click', async () => {
        const name = await promptForText('Name the new profile (copies the current settings)', '');
        if (!name) {
            return;
        }
        if (!createProfile(name, editingProfile)) {
            toast('A profile with that name already exists.', 'warning');
            return;
        }
        editingProfile = name;
        refresh();
    });

    renameButton.addEventListener('click', async () => {
        const current = editingProfile;
        const name = await promptForText('Rename this profile', current);
        if (!name || name === current) {
            return;
        }
        if (!renameProfile(current, name)) {
            toast('A profile with that name already exists.', 'warning');
            return;
        }
        editingProfile = name;
        refresh();
    });

    deleteButton.addEventListener('click', async () => {
        const current = editingProfile;
        if (!await confirmAction(`Delete the profile “${current}”? This cannot be undone.`)) {
            return;
        }
        if (!deleteProfile(current)) {
            toast('Keep at least one profile.', 'warning');
            return;
        }
        toast(`Deleted “${current}”.`, 'success');
        editingProfile = resolveProfile().name;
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
            const noun = imported.length === 1 ? 'profile' : 'profiles';
            toast(`Imported ${imported.length} ${noun}.`, 'success');
            editingProfile = imported[0] ?? editingProfile;
            refresh();
        });
        picker.click();
    });

    characterSelect.addEventListener('change', async () => {
        await setCharacterProfile(characterSelect.value);
        editingProfile = characterSelect.value || resolveProfile().name;
        refresh();
    });

    chatSelect.addEventListener('change', () => {
        setChatProfile(chatSelect.value);
        editingProfile = chatSelect.value || resolveProfile().name;
        refresh();
    });

    applyButton.addEventListener('click', () => {
        const rules = getEditableRules(editingProfile) ?? {};
        const result = applyTags(rules);

        if (!result.ok) {
            toast(result.error, 'error');
            return;
        }
        if (!result.changed) {
            toast('The current context template already has these tags.', 'info');
        } else {
            const noun = result.applied.length === 1 ? 'section' : 'sections';
            toast(`Tagged ${result.applied.length} ${noun} in the current template.`, 'success');
        }
        if (result.skipped.length) {
            console.info('[Prompt Tags] Sections not updated in the context template:\n' + result.skipped.map(describeSkip).join('\n'));
        }
        refresh();
    });

    restoreButton.addEventListener('click', () => {
        const rules = getEditableRules(editingProfile) ?? {};
        const result = restore(rules);
        if (!result.ok) {
            toast(result.error, 'warning');
            return;
        }
        toast(result.exact ? 'Restored the previous context template.' : 'Removed this profile\'s tags from the template.', 'success');
        refresh();
    });

    presetButton.addEventListener('click', async () => {
        const name = await promptForText('Name the tagged context preset', '');
        if (!name) {
            return;
        }
        const rules = getEditableRules(editingProfile) ?? {};
        const result = await saveAsPreset(name, rules);
        if (!result.ok) {
            toast(result.error, 'error');
            return;
        }
        toast(`Saved the context preset “${result.name}”.`, 'success');
    });

    refresh();
    return refresh;
}

export function removeSettings() {
    document.getElementById(DRAWER_ID)?.remove();
}
