import { expect, test } from '@playwright/test';

async function openDrawer(page) {
    await page.goto('/test/browser/fixture.html');
    await page.waitForFunction(() => window.__ready === true);
    await page.locator('#promptTags-drawer > .promptTags-drawer-toggle').click();
}

function rowWithText(container, text) {
    return container.locator('.promptTags-section').filter({ hasText: text }).first();
}

test('drawer stays open with the host delegated toggle', async ({ page }) => {
    await page.goto('/test/browser/fixture.html');
    await page.waitForFunction(() => window.__ready === true);

    const toggle = page.locator('#promptTags-drawer > .promptTags-drawer-toggle');
    const content = page.locator('#promptTags-content');
    const chevron = toggle.locator('.inline-drawer-icon');

    await expect(content).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(content).toHaveAttribute('aria-hidden', 'true');

    await toggle.click();
    await expect(content).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(content).toHaveAttribute('aria-hidden', 'false');
    await expect(chevron).toHaveClass(/up/);
    await expect(chevron).toHaveClass(/fa-circle-chevron-up/);

    await toggle.click();
    await expect(content).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(content).toHaveAttribute('aria-hidden', 'true');
    await expect(chevron).toHaveClass(/down/);
    await expect(chevron).toHaveClass(/fa-circle-chevron-down/);
});

test('preset prompt disclosure has a visible action and supports keyboard toggling', async ({ page }) => {
    await openDrawer(page);

    const presetGroup = page.locator('.promptTags-preset-overrides details.promptTags-group');
    const summary = presetGroup.locator('summary');

    await expect(summary).toContainText('Show prompts');
    await expect(presetGroup).not.toHaveAttribute('open', '');

    await summary.click();
    await expect(presetGroup).toHaveAttribute('open', '');
    await expect(summary).toContainText('Hide prompts');

    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(presetGroup).not.toHaveAttribute('open', '');
    await expect(summary).toContainText('Show prompts');
});

test('profile group disclosure has a visible action and supports keyboard toggling', async ({ page }) => {
    await openDrawer(page);

    const instructionsGroup = page.locator('.promptTags-sections').first()
        .locator(':scope > details.promptTags-group')
        .filter({ hasText: 'Instructions' });
    const summary = instructionsGroup.locator('summary');

    await expect(summary).toContainText('Show sections');
    await expect(instructionsGroup).not.toHaveAttribute('open', '');

    await summary.click();
    await expect(instructionsGroup).toHaveAttribute('open', '');
    await expect(summary).toContainText('Hide sections');

    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(instructionsGroup).not.toHaveAttribute('open', '');
    await expect(summary).toContainText('Show sections');
});

test('inherited preset rules are accurate, read-only, and have unique control IDs', async ({ page }) => {
    await openDrawer(page);

    await expect(page.locator('.promptTags-overview')).toContainText('Default');
    const scopeLabels = await page.locator('.promptTags-scope-field > label').allTextContents();
    expect(scopeLabels).toEqual(['1. This chat', '2. This character', '3. This preset', '4. Default']);

    const presetGroup = page.locator('.promptTags-preset-overrides details.promptTags-group');
    await presetGroup.locator('summary').click();
    const presetRow = rowWithText(presetGroup, 'Character Description');
    const profileRow = rowWithText(page.locator('.promptTags-sections').first(), 'Character Description');
    const presetToggle = presetRow.locator('.promptTags-section-toggle input');
    const presetTag = presetRow.locator('.promptTags-tag');

    await expect(presetRow).toContainText('Inherited from “Default”');
    await expect(presetToggle).toBeChecked();
    await expect(presetToggle).toBeDisabled();
    await expect(presetTag).toHaveValue('character_description');
    expect(await presetTag.evaluate(input => input.readOnly)).toBe(true);
    expect(await presetTag.getAttribute('id')).not.toBe(await profileRow.locator('.promptTags-tag').getAttribute('id'));

    const ids = await page.locator('#promptTags-drawer [id]').evaluateAll(nodes => nodes.map(node => node.id));
    expect(new Set(ids).size).toBe(ids.length);

    await presetRow.locator('.promptTags-override-toggle input').check();
    await expect(presetToggle).toBeEnabled();
    expect(await presetTag.evaluate(input => input.readOnly)).toBe(false);
    await expect.poll(() => page.evaluate(() => window.__presetData.rules.charDescription?.enabled)).toBe(true);

    await presetGroup.getByLabel('Search preset prompts').fill('character_description');
    await presetTag.selectText();
    await page.keyboard.type('replacement_tag');
    await expect(presetTag).toHaveValue('replacement_tag');
    await presetGroup.locator('summary').focus();
    await expect(presetRow).toBeHidden();
});

test('bulk preset actions use effective values and filters include disabled overrides', async ({ page }) => {
    await openDrawer(page);
    const presetGroup = page.locator('.promptTags-preset-overrides details.promptTags-group');
    await presetGroup.locator('summary').click();

    await presetGroup.getByRole('button', { name: 'Disable all effective tags' }).click();
    await expect.poll(() => page.evaluate(() => ({
        world: window.__presetData.rules.worldInfoBefore?.enabled,
        character: window.__presetData.rules.charDescription?.enabled,
    }))).toEqual({ world: false, character: false });

    await presetGroup.getByText('Show overridden only').click();
    await expect(presetGroup.locator('.promptTags-filter-count')).toHaveText('2 of 3 shown');
    await presetGroup.getByLabel('Search preset prompts').fill('House Rules');
    await expect(presetGroup.locator('.promptTags-empty-filter')).toBeVisible();

    await presetGroup.getByLabel('Search preset prompts').fill('');
    await presetGroup.getByRole('button', { name: 'Remove all overrides' }).click();
    await expect.poll(() => page.evaluate(() => Object.keys(window.__presetData.rules))).toEqual([]);
    const inheritedRow = rowWithText(presetGroup, 'Character Description');
    await expect(inheritedRow.locator('.promptTags-section-toggle input')).toBeChecked();
    await expect(inheritedRow).toContainText('Inherited from “Default”');
});

test('editing preserves the caret, conflict replacement is reversible, and import reasons stay inline', async ({ page }) => {
    await openDrawer(page);

    const profileRow = rowWithText(page.locator('.promptTags-sections').first(), 'Character Description');
    const tagInput = profileRow.locator('.promptTags-tag');
    await tagInput.focus();
    await tagInput.evaluate(input => input.setSelectionRange(9, 9));
    await page.keyboard.type('X');
    expect(await tagInput.evaluate(input => input.selectionStart)).toBe(10);
    const editedValue = await tagInput.inputValue();
    await page.evaluate(() => window.__promptTagsRefresh());
    await expect(tagInput).toHaveValue(editedValue);
    expect(await tagInput.evaluate(input => input.selectionStart)).toBe(10);

    const conflict = page.locator('.promptTags-conflict').filter({ hasText: 'World Info Format' });
    await conflict.getByText('Show current value').click();
    await expect(conflict.locator('pre')).toHaveText('<world>{0}</world>');
    await conflict.getByRole('button', { name: 'Replace World Info Format' }).click();
    await expect.poll(() => page.evaluate(() => window.__context.chatCompletionSettings.wi_format)).toBe('{0}');
    await page.locator('.promptTags-conflict-undo').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => page.evaluate(() => window.__context.chatCompletionSettings.wi_format)).toBe('<world>{0}</world>');

    await page.locator('.promptTags-action-menu > summary').click();
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import' }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles({
        name: 'profiles.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({
            format: 'sillybunny-prompt-tags',
            version: 2,
            profiles: {
                Useful: { rules: {} },
                Broken: { rules: { charDescription: { enabled: 'yes' } } },
            },
        })),
    });
    await expect(page.locator('.promptTags-import-report')).toContainText('Imported 1 profile');
    await expect(page.locator('.promptTags-import-report')).toContainText('Broken: rules.charDescription.enabled must be a boolean.');
});

test('the settings drawer remains usable at a narrow mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openDrawer(page);
    await page.locator('.promptTags-preset-overrides details.promptTags-group > summary').click();

    const profileSummaries = page.locator('.promptTags-sections').first()
        .locator(':scope > details.promptTags-group > summary');
    await expect(profileSummaries).toHaveCount(4);
    await expect(profileSummaries.nth(1)).toContainText('Show sections');

    const summaryLayout = await profileSummaries.evaluateAll(summaries => summaries.map(summary => {
        const summaryRect = summary.getBoundingClientRect();
        return {
            overflows: summary.scrollWidth > summary.clientWidth,
            childrenFit: [...summary.children].every(child => {
                const childRect = child.getBoundingClientRect();
                return childRect.left >= summaryRect.left - 1 && childRect.right <= summaryRect.right + 1;
            }),
        };
    }));
    expect(summaryLayout.every(layout => !layout.overflows && layout.childrenFit)).toBe(true);

    const layout = await page.evaluate(() => ({
        pageWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overviewColumns: getComputedStyle(document.querySelector('.promptTags-overview')).gridTemplateColumns.split(' ').length,
        ruleColumns: getComputedStyle(document.querySelector('.promptTags-row')).gridTemplateColumns.split(' ').length,
    }));
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.pageWidth);
    expect(layout.overviewColumns).toBe(2);
    expect(layout.ruleColumns).toBe(1);
    await expect(page.getByRole('button', { name: 'Disable all effective tags' })).toBeVisible();
});
