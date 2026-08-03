import { createBlankRule, createDefaultRules, GROUPS, MODULE_NAME, SECTION_IDS, SECTIONS } from './sections.js';
import { isValidTagName } from './wrap.js';
import {
    clearAllPresetRules,
    clearPresetRule,
    getCurrentPresetName,
    getPresetRuleOverrides,
    isPresetScopeAvailable,
    listPresetPrompts,
    setPresetRule,
} from './preset-store.js';
import { applyFix, detectLiveConflicts } from './conflicts.js';
import {
    applyTags,
    getRecoveryState,
    removeTags,
    restore,
    saveAsPreset,
} from './context-template.js';
import {
    describeSkip,
    SKIP_ALREADY_TAGGED,
    SKIP_MULTIPLE,
    SKIP_NOT_REFERENCED,
    SKIP_NO_TEMPLATE,
} from './story-string.js';
import {
    createProfile,
    deleteProfile,
    exportProfiles,
    getActiveRules,
    getAssignmentState,
    getEditableRules,
    getSettings,
    importProfiles,
    INHERIT,
    listProfiles,
    MAX_IMPORT_BYTES,
    renameProfile,
    resolveProfile,
    save,
    setActiveProfile,
    setChatProfile,
    setCharacterProfile,
    setEnabled,
    setPresetProfile,
} from './settings.js';

const DRAWER_ID = `${MODULE_NAME}-drawer`;
const CONTENT_ID = `${MODULE_NAME}-content`;
const INVALID_ASSIGNMENT = '__promptTags_invalid_assignment__';

let existingRefresh = null;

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

async function confirmAction(title, message) {
    const ctx = SillyTavern.getContext();

    if (ctx.Popup?.show?.confirm) {
        const result = await ctx.Popup.show.confirm(title, message);
        return result === ctx.POPUP_RESULT?.AFFIRMATIVE;
    }

    const result = await ctx.callGenericPopup(message, ctx.POPUP_TYPE.CONFIRM);
    return result === true || result === 1 || result === ctx.POPUP_RESULT?.AFFIRMATIVE;
}

function errorText(error, fallback) {
    return error?.message ? `${fallback} ${error.message}` : fallback;
}

/** Runs a host-facing async operation with one consistent busy and rejection path. */
async function runAsyncAction(control, work, { onError = null } = {}) {
    if (!control || control.disabled) {
        return null;
    }

    const previousDisabled = control.disabled;
    const previousFocus = typeof document !== 'undefined' ? document.activeElement : null;
    control.disabled = true;
    control.setAttribute('aria-busy', 'true');

    try {
        return await work();
    } catch (error) {
        const message = errorText(error, 'The operation could not be completed.');
        if (onError) {
            onError(message, error);
        } else {
            toast(message, 'error');
        }
        return null;
    } finally {
        // A refresh may have changed the control's disabled state while the operation was
        // running, for example after deleting the last profile. Honor the latest desired
        // state when the drawer recorded one.
        const desiredDisabled = control.dataset.promptTagsDisabled;
        control.disabled = desiredDisabled === undefined ? previousDisabled : desiredDisabled === 'true';
        control.removeAttribute('aria-busy');
        if (previousFocus && typeof previousFocus.focus === 'function'
            && typeof document !== 'undefined'
            && !control.disabled
            && (document.activeElement === document.body || !document.activeElement)) {
            previousFocus.focus();
        }
    }
}

const skipLabels = {
    [SKIP_ALREADY_TAGGED]: 'already tagged',
    [SKIP_NOT_REFERENCED]: 'missing variable',
    [SKIP_MULTIPLE]: 'duplicate variable',
    [SKIP_NO_TEMPLATE]: 'invalid wrapper',
};

function buildStoryReport(result, operation) {
    const report = el('div', 'promptTags-operation-report');
    const applied = result.applied?.length ?? 0;
    const skipped = result.skipped ?? [];

    if (!result.ok) {
        report.append(el('strong', undefined, result.diverged ? 'Review required' : 'Text Completion update failed'));
        report.append(el('span', undefined, result.error ?? 'The operation could not be completed.'));
        return report;
    }

    if (operation === 'restore') {
        report.append(el('strong', undefined, 'Restored the saved context template.'));
        return report;
    }
    if (operation === 'remove') {
        report.append(el('strong', undefined, 'Removed matching Prompt Tags wrappers.'));
        return report;
    }

    const action = operation === 'copy' ? 'Tagged copy' : operation === 'remove' ? 'Tag removal' : 'Template update';
    let summary;
    if (!applied && !skipped.length && !result.changed) {
        summary = `${action}: no sections changed.`;
    } else {
        const appliedLabel = `${applied} applied`;
        const skippedLabel = `${skipped.length} skipped`;
        summary = `${action}: ${appliedLabel}, ${skippedLabel}.`;
    }
    report.append(el('strong', undefined, summary));

    if (skipped.length) {
        const counts = new Map();
        for (const entry of skipped) {
            const label = skipLabels[entry.reason] ?? 'not updated';
            counts.set(label, (counts.get(label) ?? 0) + 1);
        }
        const countText = [...counts.entries()].map(([label, count]) => `${count} ${label}`).join(', ');
        report.append(el('span', undefined, ` Reasons: ${countText}.`));

        const details = el('details', 'promptTags-operation-details');
        details.append(el('summary', undefined, 'Show section details'));
        const list = el('ul');
        for (const entry of skipped) {
            list.append(el('li', undefined, describeSkip(entry)));
        }
        details.append(list);
        report.append(details);
    }

    return report;
}

/** Rows keep their refs while a profile is edited and are rebuilt only when the profile changes. */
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
    const preview = el('small', 'promptTags-wrapper-preview');
    preview.setAttribute('aria-live', 'off');
    tagInput.setAttribute('aria-describedby', hint.id);
    template.setAttribute('aria-describedby', hint.id);

    wrapper.append(row, templateField, hint, preview);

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

        const wrapperText = rule.advanced
            ? String(rule.template ?? '').split('{{content}}').join('…')
            : `<${rule.tag || section.tag}> … </${rule.tag || section.tag}>`;
        preview.textContent = `Preview: ${wrapperText}`;
        preview.hidden = !rule.enabled || (rule.advanced && hasTemplateError) || (!rule.advanced && hasTagError);
    };

    checkbox.addEventListener('change', () => {
        rules[section.id].enabled = checkbox.checked;
        onEdit('enabled');
        sync();
    });

    tagInput.addEventListener('input', () => {
        rules[section.id].tag = tagInput.value.trim();
        onEdit('tag');
        sync();
    });

    template.addEventListener('input', () => {
        rules[section.id].template = template.value;
        onEdit('template');
        sync();
    });

    advancedToggle.addEventListener('click', () => {
        const rule = rules[section.id];
        rule.advanced = !rule.advanced;
        if (rule.advanced && !rule.template) {
            rule.template = `<${rule.tag || section.tag}>\n{{content}}\n</${rule.tag || section.tag}>`;
        }
        onEdit('template');
        sync();
        (rule.advanced ? template : tagInput).focus();
    });

    sync();
    return { wrapper, sync };
}

export function renderSettings() {
    const host = document.getElementById('extensions_settings2') ?? document.getElementById('extensions_settings');
    if (!host || document.getElementById(DRAWER_ID)) {
        return existingRefresh;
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
    const addButton = actionButton('Duplicate', 'fa-copy');
    const renameButton = actionButton('Rename', 'fa-pencil');
    const resetButton = actionButton('Reset', 'fa-rotate-left');
    const deleteButton = actionButton('Delete', 'fa-trash');
    const exportButton = actionButton('Export', 'fa-file-export');
    const importButton = actionButton('Import', 'fa-file-import');
    profileActions.append(addButton, renameButton, resetButton, deleteButton, exportButton, importButton);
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
    const presetSelect = createAssignment('This preset', `${MODULE_NAME}-preset-profile`);
    const characterSelect = createAssignment('This character', `${MODULE_NAME}-character-profile`);
    const chatSelect = createAssignment('This chat', `${MODULE_NAME}-chat-profile`);
    profileSection.append(assignmentGrid);

    const activeNote = el('p', 'promptTags-status');
    activeNote.setAttribute('aria-live', 'polite');
    activeNote.tabIndex = -1;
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
    const presetHost = el('div', 'promptTags-sections promptTags-preset-sections');
    rulesSection.append(presetHost);
    content.append(rulesSection);

    // Text Completion
    const textSection = el('section', 'promptTags-panel-section promptTags-text-completion');
    textSection.append(el('h3', 'promptTags-heading', 'Text Completion'));
    textSection.append(el('p', 'promptTags-note', 'Chat Completion applies tags automatically. For Text Completion, save a tagged copy or update the active context template.'));

    const storyRow = el('div', 'promptTags-actions promptTags-story-actions');
    const presetButton = actionButton('Save tagged copy', 'fa-copy');
    const applyButton = actionButton('Update current template', 'fa-pen-to-square');
    const restoreButton = actionButton('Restore saved version', 'fa-rotate-left');
    const removeButton = actionButton('Remove this profile\'s tags', 'fa-eraser');
    storyRow.append(presetButton, applyButton, restoreButton, removeButton);
    textSection.append(storyRow);

    const storyRecoveryNote = el('small', 'promptTags-note promptTags-story-recovery');
    textSection.append(storyRecoveryNote);
    const storyStatus = el('div', 'promptTags-status promptTags-story-status');
    storyStatus.setAttribute('role', 'status');
    storyStatus.setAttribute('aria-live', 'polite');
    storyStatus.hidden = true;
    textSection.append(storyStatus);
    content.append(textSection);

    // Wiring
    let editingProfile = resolveProfile().name;
    let sectionRefs = [];
    let groupRefs = [];
    let builtForProfile = null;
    let presetRows = [];
    let presetPrompts = [];
    let presetWorkingRules = {};
    let presetCountRef = null;
    let presetNoteUpdaters = [];
    let builtForPreset = null;
    const groupOpenState = new Map();
    let storyOperation = null;
    let conflictSignature = '';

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
        const rules = getEditableRules(editingProfile);
        if (!rules) {
            return;
        }

        sectionTitle.textContent = `Sections in “${editingProfile}”`;

        if (builtForProfile === editingProfile && sectionRefs.length) {
            for (const row of sectionRefs) {
                row.sync();
            }
            updateGroupCounts();
            return;
        }

        sectionHost.replaceChildren();
        sectionRefs = [];
        groupRefs = [];

        for (const group of GROUPS) {
            const members = SECTIONS.filter(section => section.group === group.id);
            if (!members.length) {
                continue;
            }

            const details = el('details', 'promptTags-group');
            details.open = groupOpenState.has(group.id) ? groupOpenState.get(group.id) : group.id === 'character';
            details.addEventListener('toggle', () => groupOpenState.set(group.id, details.open));
            const summary = el('summary', 'promptTags-group-summary');
            const groupLabel = el('span', 'promptTags-group-label', group.label);
            const count = el('span', 'promptTags-group-count');
            summary.append(groupLabel, count);
            details.append(summary);

            const groupBody = el('div', 'promptTags-group-body');
            const groupActions = el('div', 'promptTags-actions promptTags-group-actions');
            const enableAllButton = actionButton('Enable all', 'fa-check');
            const disableAllButton = actionButton('Disable all', 'fa-xmark');
            const resetGroupButton = actionButton('Reset group', 'fa-rotate-left');
            groupActions.append(enableAllButton, disableAllButton, resetGroupButton);
            groupBody.append(groupActions);

            const updateGroup = (operation) => {
                const defaults = operation === 'reset' ? createDefaultRules() : null;
                for (const section of members) {
                    if (operation === 'reset') {
                        Object.assign(rules[section.id], defaults[section.id]);
                    } else {
                        rules[section.id].enabled = operation === 'enable';
                    }
                }
                save();
                for (const row of sectionRefs) {
                    row.sync();
                }
                updateGroupCounts();
                storyOperation = null;
                renderRecoveryControls();
                conflictSignature = '';
                renderConflicts();
            };
            enableAllButton.addEventListener('click', () => updateGroup('enable'));
            disableAllButton.addEventListener('click', () => updateGroup('disable'));
            resetGroupButton.addEventListener('click', () => {
                runAsyncAction(resetGroupButton, async () => {
                    if (await confirmAction('Reset section group', `Reset all settings in “${group.label}” to their defaults?`)) {
                        updateGroup('reset');
                    }
                });
            });

            for (const section of members) {
                const row = buildSectionRow(section, rules, (kind) => {
                    save();
                    updateGroupCounts();
                    storyOperation = null;
                    renderRecoveryControls();
                    if (kind === 'enabled') {
                        conflictSignature = '';
                        renderConflicts();
                    }
                });
                groupBody.append(row.wrapper);
                sectionRefs.push(row);
            }
            details.append(groupBody);
            sectionHost.append(details);
            groupRefs.push({ count, members });
        }

        updateGroupCounts();
        builtForProfile = editingProfile;
    };

    const updatePresetCount = () => {
        if (!presetCountRef) {
            return;
        }
        const tagged = presetPrompts.filter(prompt => presetWorkingRules[prompt.identifier]?.enabled).length;
        presetCountRef.textContent = `${tagged} of ${presetPrompts.length} tagged`;
    };

    /**
     * Renders the prompts belonging to the equipped preset.
     *
     * These are stored on the preset itself, so the list and the rules both change when another
     * preset is equipped. Rows reuse buildSectionRow by presenting each prompt as a section.
     */
    const rebuildPresetPrompts = () => {
        const available = isPresetScopeAvailable();
        const presetName = available ? getCurrentPresetName() : '';

        if (!available) {
            presetHost.replaceChildren();
            const note = el('p', 'promptTags-note', 'Preset prompts apply to Chat Completion. Switch to a Chat Completion API to tag them.');
            presetHost.append(note);
            presetRows = [];
            presetNoteUpdaters = [];
            presetCountRef = null;
            builtForPreset = null;
            return;
        }

        const overrides = getPresetRuleOverrides();
        presetPrompts = listPresetPrompts(SECTION_IDS);

        // Keyed on the preset and its prompt list only, deliberately not on the stored rules.
        // Saving a preset field makes the host save settings, which brings us back here; if
        // storing the first rule for a prompt counted as a change, the panel would rebuild
        // underneath the user and take focus out of the field they are typing in. Callers that
        // really do replace the rules (clear, revert) set builtForPreset to null instead.
        const signature = JSON.stringify([presetName, presetPrompts.map(p => p.identifier)]);
        if (builtForPreset === signature && presetRows.length) {
            for (const row of presetRows) {
                row.sync();
            }
            for (const updateNote of presetNoteUpdaters) {
                updateNote();
            }
            updatePresetCount();
            return;
        }

        presetWorkingRules = {};
        for (const prompt of presetPrompts) {
            presetWorkingRules[prompt.identifier] = overrides[prompt.identifier]
                ? { ...overrides[prompt.identifier] }
                : createBlankRule(prompt.suggestedTag);
        }

        presetHost.replaceChildren();
        presetRows = [];
        presetNoteUpdaters = [];

        const details = el('details', 'promptTags-group');
        const openKey = '__preset__';
        details.open = groupOpenState.has(openKey) ? groupOpenState.get(openKey) : false;
        details.addEventListener('toggle', () => groupOpenState.set(openKey, details.open));

        const summary = el('summary', 'promptTags-group-summary');
        summary.append(el('span', 'promptTags-group-label', `Prompts in “${presetName}”`));
        presetCountRef = el('span', 'promptTags-group-count');
        summary.append(presetCountRef);
        details.append(summary);

        const groupBody = el('div', 'promptTags-group-body');
        groupBody.append(el('small', 'promptTags-note', 'These tags are saved inside this preset and travel with it when the preset is exported. They override the profile for the same prompt.'));

        if (!presetPrompts.length) {
            presetCountRef.remove();
            presetCountRef = null;
            groupBody.append(el('p', 'promptTags-note', 'This preset has no taggable prompts yet. Add one in the Prompt Manager.'));
            details.append(groupBody);
            presetHost.append(details);
            builtForPreset = signature;
            return;
        }

        const groupActions = el('div', 'promptTags-actions promptTags-group-actions');
        const disableAllButton = actionButton('Disable all', 'fa-xmark');
        const clearAllButton = actionButton('Clear preset tags', 'fa-eraser');
        groupActions.append(disableAllButton, clearAllButton);
        groupBody.append(groupActions);

        disableAllButton.addEventListener('click', () => {
            for (const identifier of Object.keys(presetWorkingRules)) {
                if (presetWorkingRules[identifier].enabled) {
                    presetWorkingRules[identifier].enabled = false;
                    setPresetRule(identifier, presetWorkingRules[identifier]);
                }
            }
            for (const row of presetRows) {
                row.sync();
            }
            updatePresetCount();
        });

        clearAllButton.addEventListener('click', () => {
            runAsyncAction(clearAllButton, async () => {
                if (!await confirmAction('Clear preset tags', `Remove every prompt tag stored in “${presetName}”?`)) {
                    return;
                }
                clearAllPresetRules();
                builtForPreset = null;
                rebuildPresetPrompts();
            });
        });

        for (const prompt of presetPrompts) {
            const meta = el('div', 'promptTags-preset-meta');
            const overrideNote = el('small', 'promptTags-note');
            const revertButton = actionButton('Use profile setting', 'fa-rotate-left');
            meta.append(overrideNote, revertButton);

            const updateOverrideNote = () => {
                const stored = Object.hasOwn(getPresetRuleOverrides(), prompt.identifier);
                revertButton.hidden = !stored;
                if (stored && prompt.isKnownSection) {
                    overrideNote.textContent = 'Overrides the profile setting for this section.';
                } else if (prompt.isKnownSection) {
                    overrideNote.textContent = 'Currently follows the profile.';
                } else if (stored) {
                    overrideNote.textContent = 'Saved in this preset.';
                } else {
                    overrideNote.textContent = 'Not tagged in this preset yet.';
                }
            };

            revertButton.addEventListener('click', () => {
                clearPresetRule(prompt.identifier);
                builtForPreset = null;
                rebuildPresetPrompts();
            });

            const descriptor = { id: prompt.identifier, label: prompt.label, tag: prompt.suggestedTag };
            const row = buildSectionRow(descriptor, presetWorkingRules, () => {
                setPresetRule(prompt.identifier, presetWorkingRules[prompt.identifier]);
                updatePresetCount();
                updateOverrideNote();
            });

            row.wrapper.append(meta);
            updateOverrideNote();

            groupBody.append(row.wrapper);
            presetRows.push(row);
            presetNoteUpdaters.push(updateOverrideNote);
        }

        details.append(groupBody);
        presetHost.append(details);
        updatePresetCount();
        builtForPreset = signature;
    };

    function renderConflicts() {
        const settings = getSettings();
        const resolved = resolveProfile();
        // The effective rules, not just the profile's: a preset override can enable a section
        // the profile leaves off, and that section can still collide with a host format setting.
        const rules = getActiveRules();
        const conflicts = detectLiveConflicts(rules);

        const signature = JSON.stringify({
            enabled: settings.enabled,
            profile: resolved.name,
            scope: resolved.scope,
            editingProfile,
            conflicts,
        });
        if (signature === conflictSignature) {
            return;
        }
        conflictSignature = signature;
        conflictBox.replaceChildren();

        const inactivePrefix = settings.enabled ? '' : 'Preview while Prompt Tags is disabled: ';
        const profilePrefix = editingProfile === resolved.name ? '' : `Active profile “${resolved.name}”: `;

        for (const conflict of conflicts) {
            const item = el('div', 'promptTags-conflict');
            const icon = el('i', 'fa-solid fa-triangle-exclamation');
            icon.setAttribute('aria-hidden', 'true');
            item.append(icon, el('span', undefined, `${inactivePrefix}${profilePrefix}${conflict.message}`));

            if (conflict.fix) {
                const resetLabels = {
                    wi_format: 'World Info Format',
                    personality_format: 'Personality Format',
                    scenario_format: 'Scenario Format',
                };
                const label = `Reset ${resetLabels[conflict.fix] ?? 'format'}`;
                const fixButton = actionButton(label, undefined, 'promptTags-fix');
                fixButton.setAttribute('aria-label', label);
                fixButton.addEventListener('click', () => {
                    if (applyFix(conflict.fix)) {
                        toast('Reset the overlapping format.', 'success');
                        conflictSignature = '';
                        renderConflicts();
                        activeNote.focus();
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

    function setAssignmentSelect(select, state) {
        fillProfileSelect(select, { includeInherit: true });
        if (state.assigned && !state.valid) {
            const option = el('option', undefined, `Unavailable profile: ${state.reference}`);
            option.value = INVALID_ASSIGNMENT;
            option.title = 'Choose Use inherited profile to clear this assignment.';
            select.append(option);
            select.value = INVALID_ASSIGNMENT;
            return;
        }
        select.value = state.profileName || INHERIT;
    }

    function renderStoryOperation() {
        storyStatus.replaceChildren();
        if (!storyOperation) {
            storyStatus.hidden = true;
            return;
        }
        storyStatus.append(buildStoryReport(storyOperation.result, storyOperation.operation));
        storyStatus.hidden = false;
    }

    function renderRecoveryControls() {
        const rules = getEditableRules(editingProfile) ?? {};
        const recovery = getRecoveryState(rules);
        restoreButton.disabled = !recovery.hasBackup;
        restoreButton.dataset.promptTagsDisabled = String(restoreButton.disabled);
        removeButton.disabled = !recovery.canRemove;
        removeButton.dataset.promptTagsDisabled = String(removeButton.disabled);

        if (!recovery.hasBackup && !recovery.canRemove) {
            storyRecoveryNote.textContent = 'No saved version or matching wrappers are available for this preset.';
        } else if (recovery.diverged) {
            storyRecoveryNote.textContent = 'The current template changed after tagging. Review it before restoring; tag removal keeps other edits.';
        } else if (recovery.hasBackup) {
            storyRecoveryNote.textContent = 'A saved version for the active context preset is available.';
        } else {
            storyRecoveryNote.textContent = 'No saved version is available. You can remove matching wrappers from the current template.';
        }
    }

    function refresh() {
        ensureEditingProfile();
        const settings = getSettings();
        const ctx = SillyTavern.getContext();
        const resolved = resolveProfile();
        const characterState = getAssignmentState('character');
        const chatState = getAssignmentState('chat');
        const presetState = getAssignmentState('preset');
        const presetAvailable = isPresetScopeAvailable();

        enabledBox.checked = !!settings.enabled;

        fillProfileSelect(editorSelect);
        editorSelect.value = editingProfile;

        fillProfileSelect(defaultSelect);
        defaultSelect.value = settings.activeProfile;

        setAssignmentSelect(presetSelect, presetAvailable ? presetState : { assigned: false, valid: true, profileName: '' });
        presetSelect.disabled = !presetAvailable;
        presetSelect.dataset.promptTagsDisabled = String(!presetAvailable);
        presetSelect.title = presetAvailable
            ? `Applies while “${getCurrentPresetName()}” is equipped.`
            : 'Preset bindings apply to Chat Completion presets.';

        const character = ctx.characters?.[ctx.characterId];
        setAssignmentSelect(characterSelect, character ? characterState : { assigned: false, valid: true, profileName: '' });
        characterSelect.disabled = !character;
        characterSelect.dataset.promptTagsDisabled = String(!character);
        setAssignmentSelect(chatSelect, chatState);
        chatSelect.disabled = !ctx.chatMetadata;
        chatSelect.dataset.promptTagsDisabled = String(!ctx.chatMetadata);

        const statusText = {
            chat: `Using “${resolved.name}” for this chat through a chat override.`,
            character: `Using “${resolved.name}” through this character's override.`,
            preset: `Using “${resolved.name}” because the equipped preset is bound to it.`,
            global: `Using “${resolved.name}” as the default profile.`,
        }[resolved.scope];
        const invalidAssignments = [characterState, chatState, presetState].filter(state => state.assigned && !state.valid);
        const invalidNote = invalidAssignments.length
            ? ` An override references an unavailable profile (${invalidAssignments.map(state => `“${state.reference}”`).join(', ')}); choose “Use inherited profile” to clear it.`
            : '';
        activeNote.textContent = (editingProfile === resolved.name
            ? statusText
            : `${statusText} Editing “${editingProfile}”.`) + invalidNote;

        deleteButton.disabled = listProfiles().length <= 1;
        deleteButton.dataset.promptTagsDisabled = String(deleteButton.disabled);
        renderRecoveryControls();

        rebuildSections();
        rebuildPresetPrompts();
        renderConflicts();
        renderStoryOperation();
    }

    enabledBox.addEventListener('change', () => {
        setEnabled(enabledBox.checked);
        conflictSignature = '';
        storyOperation = null;
        refresh();
    });

    editorSelect.addEventListener('change', () => {
        editingProfile = editorSelect.value;
        storyOperation = null;
        refresh();
    });

    defaultSelect.addEventListener('change', () => {
        setActiveProfile(defaultSelect.value);
        editingProfile = defaultSelect.value;
        conflictSignature = '';
        storyOperation = null;
        refresh();
    });

    addButton.addEventListener('click', () => {
        runAsyncAction(addButton, async () => {
            const name = await promptForText('Name the duplicate profile', `${editingProfile} copy`);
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
    });

    resetButton.addEventListener('click', () => {
        runAsyncAction(resetButton, async () => {
            if (!await confirmAction('Reset profile', `Reset “${editingProfile}” to the shipped defaults?`)) {
                return;
            }
            const rules = getEditableRules(editingProfile);
            const defaults = createDefaultRules();
            for (const section of SECTIONS) {
                Object.assign(rules[section.id], defaults[section.id]);
            }
            save();
            storyOperation = null;
            conflictSignature = '';
            toast(`Reset “${editingProfile}”.`, 'success');
            refresh();
        });
    });

    renameButton.addEventListener('click', () => {
        runAsyncAction(renameButton, async () => {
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
    });

    deleteButton.addEventListener('click', () => {
        runAsyncAction(deleteButton, async () => {
            const current = editingProfile;
            if (!await confirmAction('Delete profile', `Delete the profile “${current}”? This cannot be undone.`)) {
                return;
            }
            if (!deleteProfile(current)) {
                toast('Keep at least one profile.', 'warning');
                return;
            }
            toast(`Deleted “${current}”.`, 'success');
            editingProfile = resolveProfile().name;
            conflictSignature = '';
            storyOperation = null;
            refresh();
        });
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
        picker.addEventListener('change', () => {
            runAsyncAction(importButton, async () => {
                const file = picker.files?.[0];
                if (!file) {
                    return;
                }
                if (file.size > MAX_IMPORT_BYTES) {
                    toast('That import is too large. Choose a file smaller than 1 MB.', 'error');
                    return;
                }
                const result = importProfiles(await file.text());
                if (result.error) {
                    toast(result.error, 'error');
                    return;
                }
                const noun = result.imported.length === 1 ? 'profile' : 'profiles';
                if (result.rejected.length) {
                    toast(`Imported ${result.imported.length} ${noun}; rejected ${result.rejected.length} invalid profile(s).`, 'warning');
                } else {
                    toast(`Imported ${result.imported.length} ${noun}.`, 'success');
                }
                editingProfile = result.imported[0] ?? editingProfile;
                refresh();
            });
        });
        picker.click();
    });

    characterSelect.addEventListener('change', () => {
        runAsyncAction(characterSelect, async () => {
            const value = characterSelect.value === INVALID_ASSIGNMENT ? INHERIT : characterSelect.value;
            if (!await setCharacterProfile(value)) {
                throw new Error('The current character is unavailable.');
            }
            editingProfile = value || resolveProfile().name;
            conflictSignature = '';
            storyOperation = null;
            refresh();
        });
    });

    chatSelect.addEventListener('change', () => {
        const value = chatSelect.value === INVALID_ASSIGNMENT ? INHERIT : chatSelect.value;
        if (!setChatProfile(value)) {
            toast('The current chat is unavailable.', 'error');
            refresh();
            return;
        }
        editingProfile = value || resolveProfile().name;
        conflictSignature = '';
        storyOperation = null;
        refresh();
    });

    presetSelect.addEventListener('change', () => {
        const value = presetSelect.value === INVALID_ASSIGNMENT ? INHERIT : presetSelect.value;
        if (!setPresetProfile(value)) {
            toast('The equipped preset is unavailable.', 'error');
            refresh();
            return;
        }
        editingProfile = value || resolveProfile().name;
        conflictSignature = '';
        storyOperation = null;
        refresh();
    });

    applyButton.addEventListener('click', () => {
        runAsyncAction(applyButton, async () => {
            const rules = getEditableRules(editingProfile) ?? {};
            let result = applyTags(rules);

            if (result.diverged) {
                const proceed = await confirmAction(
                    'Review context template',
                    'The template changed after Prompt Tags saved it. Updating may overwrite those edits. Continue? Tag removal is safer when you want to keep them.',
                );
                if (!proceed) {
                    storyOperation = { result, operation: 'update' };
                    renderStoryOperation();
                    return;
                }
                result = applyTags(rules, { force: true });
            }

            storyOperation = { result, operation: 'update' };
            if (!result.ok) {
                toast(result.error, 'error');
            } else if (result.changed) {
                toast(`Updated ${result.applied.length} section(s) in the current template.`, 'success');
            } else {
                toast('The current context template did not change.', 'info');
            }
            if (result.skipped?.length) {
                console.info('[Prompt Tags] Sections not updated in the context template:\n' + result.skipped.map(describeSkip).join('\n'));
            }
            refresh();
        });
    });

    restoreButton.addEventListener('click', () => {
        runAsyncAction(restoreButton, async () => {
            const rules = getEditableRules(editingProfile) ?? {};
            const state = getRecoveryState(rules);
            let result;
            if (state.diverged) {
                const proceed = await confirmAction(
                    'Restore saved version',
                    'The current template changed after tagging. Restoring will replace those edits. Continue?',
                );
                if (!proceed) {
                    result = { ok: false, diverged: true, error: 'Restore cancelled. The current template was not changed.' };
                } else {
                    result = restore(rules, { force: true });
                }
            } else {
                result = restore(rules);
            }
            storyOperation = { result, operation: 'restore' };
            if (!result.ok) {
                toast(result.error, 'warning');
            } else {
                toast('Restored the saved context template.', 'success');
            }
            refresh();
        });
    });

    removeButton.addEventListener('click', () => {
        runAsyncAction(removeButton, async () => {
            const rules = getEditableRules(editingProfile) ?? {};
            const result = removeTags(rules);
            storyOperation = { result, operation: 'remove' };
            if (!result.ok) {
                toast(result.error, 'warning');
            } else {
                toast('Removed this profile’s tags from the current template.', 'success');
            }
            refresh();
        });
    });

    presetButton.addEventListener('click', () => {
        runAsyncAction(presetButton, async () => {
            const rules = getEditableRules(editingProfile) ?? {};
            let initial = '';
            while (true) {
                const name = await promptForText('Name the tagged context preset', initial);
                if (!name) {
                    return;
                }
                const result = await saveAsPreset(name, rules);
                if (result.code === 'preset-collision') {
                    storyOperation = { result, operation: 'copy' };
                    renderStoryOperation();
                    toast(result.error, 'warning');
                    initial = result.suggestedName;
                    continue;
                }
                storyOperation = { result, operation: 'copy' };
                if (!result.ok) {
                    toast(result.error, 'error');
                    renderStoryOperation();
                    return;
                }
                toast(`Saved the context preset “${result.name}”.`, 'success');
                if (result.skipped?.length) {
                    console.info('[Prompt Tags] Sections not updated in the saved context preset:\n' + result.skipped.map(describeSkip).join('\n'));
                }
                refresh();
                return;
            }
        });
    });

    refresh();
    existingRefresh = refresh;
    return refresh;
}

export function removeSettings() {
    document.getElementById(DRAWER_ID)?.remove();
    existingRefresh = null;
}
