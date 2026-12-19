const { test, expect } = require('@playwright/test');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const appURL = pathToFileURL(path.join(__dirname, '../index.html')).href;

// Record the frequency of every tone the app starts, in order.
async function recordTones(page) {
    await page.addInitScript(() => {
        window.startedTones = [];
        const start = OscillatorNode.prototype.start;
        OscillatorNode.prototype.start = function(...args) {
            window.startedTones.push(Math.round(this.frequency.value));
            return start.apply(this, args);
        };
    });
    await page.reload();
}

const choose = (page, id, name) => page.locator(id).getByRole('button', { name, exact: true }).click();

async function progression(page, scale = 'Major', name = 'I-V-vi-IV') {
    await page.getByRole('tab', { name: 'Progressions', exact: true }).click();
    await choose(page, '#progression-tonic-list', 'C');
    await choose(page, '#progression-type-list', scale);
    await choose(page, '#progression-list', name);
}

async function fitsViewport(page) {
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    const elements = page.locator('.tab-content.active svg, .tab-content.active table, .tab-content.active .scale-block, .tab-btn');
    for (const element of await elements.all()) {
        if (!await element.isVisible()) continue;
        const box = await element.boundingBox();
        expect(box.x, 'element extends past left edge').toBeGreaterThanOrEqual(-1);
        expect(box.x + box.width, 'element extends past right edge').toBeLessThanOrEqual(page.viewportSize().width + 1);
    }
}

test.beforeEach(async ({ page }) => {
    page.on('pageerror', error => { throw error; });
    await page.goto(appURL);
});

test('tabs switch panels with click and keyboard', async ({ page }) => {
    await expect(page.getByRole('tab')).toHaveText(['Keys', 'Scales', 'Chords', 'Progressions']);
    for (const name of ['Scales', 'Chords', 'Progressions', 'Keys']) {
        const tab = page.getByRole('tab', { name, exact: true });
        await tab.focus();
        await page.keyboard.press('Enter');
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByRole('tabpanel')).toHaveCount(1);
        await expect(page.getByRole('tabpanel', { name, exact: true })).toBeVisible();
    }
});

test('key selection and collapsed sections work with the keyboard', async ({ page }) => {
    await page.getByRole('button', { name: 'C major', exact: true }).focus();
    await page.keyboard.press('Enter');
    for (const name of ['Chord Borrowing', 'Chromatic Mediants']) {
        const heading = page.getByRole('button', { name: new RegExp(name) });
        await expect(heading).toHaveAttribute('aria-expanded', 'false');
        const section = heading.locator('..');
        await expect(section).toHaveClass(/collapsed/);
        await heading.focus();
        await page.keyboard.press('Enter');
        await expect(heading).toHaveAttribute('aria-expanded', 'true');
        await expect(section).not.toHaveClass(/collapsed/);
        await page.keyboard.press('Space');
        await expect(heading).toHaveAttribute('aria-expanded', 'false');
    }
    await page.locator('.chord-table tr[data-chord-idx="0"]').click();
    await expect(page.locator('#chord-info-panel')).toBeVisible();
    await page.locator('#clear-btn').click();
    await expect(page.locator('#info-default')).toBeVisible();
    await expect(page.locator('#chord-info-panel')).toBeHidden();
});

test('keys tab plays the scale in a loop and highlights each note', async ({ page }) => {
    await page.getByRole('button', { name: 'C major', exact: true }).click();
    const play = page.locator('#tab-keys .scale-play-btn');
    await expect(play).toHaveText(/Play/);
    const section = play.locator('xpath=ancestor::div[contains(@class,"info-section-content")]');
    const piano = await section.locator('.piano-svg').boundingBox();
    expect((await play.boundingBox()).y).toBeGreaterThanOrEqual(piano.y + piano.height);
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await expect(play).toHaveText(/Stop/);
    await expect(section.locator('.staff-svg ellipse.playing')).toHaveAttribute('data-note-index', '0');
    await expect(section.locator('.piano-svg path.playing')).toHaveAttribute('data-note-index', '0');
    await expect(section.locator('.staff-svg ellipse.playing')).toHaveAttribute('data-note-index', '1');
    await expect(section.locator('.piano-svg path.playing')).toHaveAttribute('data-note-index', '1');
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await expect(play).toHaveText(/Play/);
    await expect(section.locator('.playing')).toHaveCount(0);
    await play.click();
    await page.getByRole('tab', { name: 'Scales', exact: true }).click();
    await page.getByRole('tab', { name: 'Keys', exact: true }).click();
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await expect(section.locator('.playing')).toHaveCount(0);
});

test('scales tab plays the selected scale and keeps playing across tuning changes', async ({ page }) => {
    await page.getByRole('tab', { name: 'Scales', exact: true }).click();
    await choose(page, '#scale-tonic-list', 'A');
    await choose(page, '#scale-type-list', 'Minor pentatonic');
    const result = page.locator('#scale-result');
    const play = result.locator('.scale-play-btn');
    const section = play.locator('xpath=ancestor::div[contains(@class,"info-section-content")]');
    const piano = await section.locator('.piano-svg').boundingBox();
    expect((await play.boundingBox()).y).toBeGreaterThanOrEqual(piano.y + piano.height);
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await expect(section.locator('.staff-svg ellipse.playing')).toHaveAttribute('data-note-index', '0');
    await expect(section.locator('.piano-svg path.playing')).toHaveAttribute('data-note-index', '0');
    await result.getByRole('button', { name: 'Drop D', exact: true }).click();
    await expect(result.locator('.scale-play-btn')).toHaveAttribute('aria-pressed', 'true');
    await expect(section.locator('.staff-svg ellipse.playing')).toHaveAttribute('data-note-index', '2');
    await choose(page, '#scale-type-list', 'Major');
    await expect(result.locator('.scale-play-btn')).toHaveAttribute('aria-pressed', 'false');
    await expect(result.locator('.playing')).toHaveCount(0);
    await result.locator('.scale-play-btn').click();
    await page.getByRole('tab', { name: 'Keys', exact: true }).click();
    await page.getByRole('tab', { name: 'Scales', exact: true }).click();
    await expect(result.locator('.scale-play-btn')).toHaveAttribute('aria-pressed', 'false');
});

test('chords tab plays the chord once without highlighting', async ({ page }) => {
    await recordTones(page);
    await page.getByRole('tab', { name: 'Chords', exact: true }).click();
    await choose(page, '#chord-root-list', 'C');
    await choose(page, '#chord-type-list', 'Major');
    await choose(page, '#chord-inversion-list', 'First');
    const result = page.locator('#chord-result');
    const play = result.locator('.chord-play-btn');
    const piano = await result.locator('.piano-svg').boundingBox();
    expect((await play.boundingBox()).y).toBeGreaterThanOrEqual(piano.y + piano.height);
    await play.click();
    // E4, G4 and C5 sound together, once.
    await expect.poll(() => page.evaluate(() => window.startedTones)).toEqual([330, 392, 523]);
    await page.waitForTimeout(1200);
    expect(await page.evaluate(() => window.startedTones)).toEqual([330, 392, 523]);
    await expect(result.locator('.playing')).toHaveCount(0);
    await expect(play).not.toHaveAttribute('aria-pressed', /.*/);
});

test('scales and chords render independently and enforce inversion limits', async ({ page }) => {
    await page.getByRole('tab', { name: 'Scales', exact: true }).click();
    await choose(page, '#scale-tonic-list', 'D');
    await choose(page, '#scale-type-list', 'Dorian');
    await expect(page.locator('#scale-result h2')).toHaveText('D Dorian');
    await expect(page.locator('#scale-result .piano-svg')).toBeVisible();
    await page.getByRole('tab', { name: 'Chords', exact: true }).click();
    await choose(page, '#chord-root-list', 'C');
    await choose(page, '#chord-type-list', '7th');
    await choose(page, '#chord-inversion-list', 'Third');
    await expect(page.locator('#chord-result h2')).toContainText('Third Inversion');
    await choose(page, '#chord-type-list', 'Major');
    await expect(page.locator('#chord-inversion-list').getByRole('button', { name: 'Third' })).toBeDisabled();
    await expect(page.locator('#chord-result h2')).toHaveText('C Major');
    await page.getByRole('tab', { name: 'Scales', exact: true }).click();
    await expect(page.locator('#scale-result h2')).toHaveText('D Dorian');
});

test('progressions filter chords and preserve independent inversion controls', async ({ page }) => {
    await progression(page);
    const result = page.locator('#progression-result');
    await expect(result.locator('.chord-name-cell')).toHaveText(['C', 'G', 'Am', 'F']);
    await expect(result.locator('.piano-svg')).toHaveCount(4);
    const groups = result.getByRole('group');
    const original = await result.locator('.piano-svg').first().innerHTML();
    await groups.nth(0).getByRole('button', { name: 'First inversion' }).click();
    await expect(groups.nth(0).getByRole('button', { name: 'First inversion' })).toBeFocused();
    await expect(groups.nth(0).getByRole('button', { name: 'First inversion' })).toHaveAttribute('aria-pressed', 'true');
    await expect(groups.nth(1).getByRole('button', { name: 'Root', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await result.locator('.piano-svg').first().innerHTML()).not.toBe(original);
    await choose(page, '#progression-type-list', 'Natural minor');
    await expect(result).toBeHidden();
    await expect(page.locator('#progression-list').getByRole('button', { name: 'I-V-vi-IV', exact: true })).toBeDisabled();
    await choose(page, '#progression-type-list', 'Harmonic minor');
    await choose(page, '#progression-list', 'i-iv-V7-i');
    await expect(result.locator('.chord-name-cell')).toHaveText(['Cm', 'Fm', 'G7', 'Cm']);
    await expect(result.getByRole('button', { name: 'Third inversion' })).toHaveCount(1);
    await result.getByRole('button', { name: 'Third inversion' }).click();
    await expect(result.getByRole('button', { name: 'Third inversion' })).toHaveAttribute('aria-pressed', 'true');
    await choose(page, '#progression-tonic-list', 'C');
    await expect(result).toBeHidden();
});

test('optimize selects inversions that minimize finger movement', async ({ page }) => {
    await progression(page, 'Major', 'I-IV-vi-V');
    const result = page.locator('#progression-result');
    const optimize = result.getByRole('button', { name: 'Optimize', exact: true });
    const table = await result.locator('.chord-table').boundingBox();
    const button = await optimize.boundingBox();
    expect(button.y).toBeGreaterThanOrEqual(table.y + table.height);
    await optimize.click();
    await expect(optimize).toBeFocused();
    const groups = result.getByRole('group');
    for (const [index, name] of ['First inversion', 'Root', 'Second inversion', 'Second inversion'].entries()) {
        await expect(groups.nth(index).getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
    }
});

test('progression playback loops chords using the selected inversions and highlights the current chord', async ({ page }) => {
    await recordTones(page);
    await progression(page);
    const result = page.locator('#progression-result');
    const play = result.locator('#progression-play');
    const optimize = result.locator('#progression-optimize');
    const playBox = await play.boundingBox(), optimizeBox = await optimize.boundingBox();
    expect(playBox.x + playBox.width).toBeLessThanOrEqual(optimizeBox.x);
    expect(Math.abs(playBox.y - optimizeBox.y)).toBeLessThan(2);
    const tones = () => page.evaluate(() => window.startedTones);
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    // The current chord's table row and keyboard are highlighted, one chord at a time.
    const row = result.locator('.chord-table tr.playing');
    const section = result.locator('section.playing');
    for (const step of ['0', '1', '2', '3', '0']) {
        await expect(row).toHaveAttribute('data-chord-step', step);
        await expect(section).toHaveAttribute('data-chord-step', step);
    }
    await expect(section.locator('.piano-svg path[data-note-index]')).toHaveCount(3);
    expect(await section.locator('.piano-svg path[data-note-index]').first().evaluate(el => getComputedStyle(el).fill)).toBe('rgb(245, 158, 11)');
    // C, G, Am, F in root position, then the loop starts again on C.
    await expect.poll(async () => (await tones()).length, { timeout: 4000 }).toBeGreaterThanOrEqual(15);
    expect((await tones()).slice(0, 15)).toEqual([262, 330, 392, 392, 494, 587, 440, 523, 659, 349, 440, 523, 262, 330, 392]);
    // Changing an inversion keeps playing with the new voicing: G first inversion is B, D, G.
    await result.getByRole('group').nth(1).getByRole('button', { name: 'First inversion' }).click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    const before = (await tones()).length;
    await expect.poll(async () => (await tones()).slice(before).join(','), { timeout: 4000 }).toContain('494,587,784');
    await expect(row).toHaveCount(1);
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await expect(result.locator('.playing')).toHaveCount(0);
    const stopped = (await tones()).length;
    await page.waitForTimeout(800);
    expect((await tones()).length).toBe(stopped);
    await play.click();
    await choose(page, '#progression-list', 'I-vi-IV-V');
    await expect(play).toHaveAttribute('aria-pressed', 'false');
});

test('populated tabs fit the viewport and progression keyboards stack vertically', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: 'C major', exact: true }).focus();
    await page.keyboard.press('Enter');
    await fitsViewport(page);
    await page.getByRole('tab', { name: 'Scales', exact: true }).click();
    await choose(page, '#scale-tonic-list', 'D♯');
    await choose(page, '#scale-type-list', 'Major');
    await fitsViewport(page);
    await page.getByRole('tab', { name: 'Chords', exact: true }).click();
    await choose(page, '#chord-root-list', 'C');
    await choose(page, '#chord-type-list', '7th');
    await fitsViewport(page);
    await progression(page);
    await fitsViewport(page);
    const sections = page.locator('#progression-result section');
    let bottom = 0;
    for (const section of await sections.all()) {
        const box = await section.boundingBox();
        expect(box.y).toBeGreaterThanOrEqual(bottom);
        bottom = box.y + box.height;
        const controls = await section.getByRole('group').boundingBox();
        const keyboard = await section.locator('svg').boundingBox();
        expect(keyboard.y).toBeGreaterThanOrEqual(controls.y + controls.height);
    }
    const selectors = await page.locator('#tab-progressions .scales-selector').boundingBox();
    const result = await page.locator('#progression-result').boundingBox();
    if (page.viewportSize().width <= 950) expect(result.y).toBeGreaterThanOrEqual(selectors.y + selectors.height);
    else expect(result.x).toBeGreaterThanOrEqual(selectors.x + selectors.width);
    await testInfo.attach('progressions-layout', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
});
