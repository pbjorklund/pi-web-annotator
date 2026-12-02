import {required} from '../pi-extension/contracts.ts';
import type {Page} from 'playwright';
globalThis.__requireFixtureValue = required;
import {createBrowserFixture, addBrowserFixture, evaluateBrowserFixture} from '../scripts/browser-fixture.mts';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { firefox } from 'playwright';
import { startDemoServer } from '../scripts/serve-demo.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
async function injectAnnotator(page: Page) {
  await page.addScriptTag({ path: resolve(root, 'extension/annotation-storage.js') });
  await page.addScriptTag({ path: resolve(root, 'extension/web-annotator.js') });
  await page.waitForFunction(() => globalThis.__requireFixtureValue(globalThis.__piWebAnnotator)?.ready === true);
}

function assertInsideViewport(box: {x: number; y: number; width: number; height: number} | null, viewport: {width: number; height: number}) {
  assert.ok(box);
  assert.ok(box.x >= 7, `expected panel x ${box.x} to stay inside the viewport`);
  assert.ok(box.y >= 7, `expected panel y ${box.y} to stay inside the viewport`);
  assert.ok(box.x + box.width <= viewport.width - 7, 'expected panel right edge to stay inside the viewport');
  assert.ok(box.y + box.height <= viewport.height - 7, 'expected panel bottom edge to stay inside the viewport');
}

test('moves, clamps, resets, and restores the annotation panel', { timeout: 30_000 }, async (t) => {
  const demo = await startDemoServer(0);
  const browser = await firefox.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await demo.close();
  });

  const context = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 900, height: 600 },
  });
  const page = await context.newPage();
  await addBrowserFixture(page, () => {
    const prefix = '__pi_web_annotator_ui_test__';
    globalThis.browser = { ...createBrowserFixture(),
      storage: {
        local: {
          async get(key) {
            const raw = localStorage.getItem(prefix + key);
            const value: unknown = raw === null ? undefined : JSON.parse(raw);
            return raw === null ? {} : {[key]: value};
          },
          async set(values) {
            for (const [key, value] of Object.entries(values)) {
              localStorage.setItem(prefix + key, JSON.stringify(value));
            }
          },
        },
      },
      runtime: { ...createBrowserFixture().runtime,
        async sendMessage() { return { ok: false }; },
      },
    };
  });

  await page.goto(demo.origin, { waitUntil: 'networkidle' });
  await injectAnnotator(page);

  const panel = page.locator('#bh-panel');
  const header = page.locator('#bh-panel .h');
  const moveControl = page.getByRole('button', { name: /move annotation panel/i });
  const initial = globalThis.__requireFixtureValue(await panel.boundingBox());
  assert.ok(initial.x > 300, 'panel should start docked on the right');
  assert.match(required(await moveControl.getAttribute('aria-label')), /^Annotations 0\b/);

  const title = globalThis.__requireFixtureValue(await page.locator('#bh-panel .ttl').boundingBox());
  await page.mouse.move(title.x + title.width / 2, title.y + title.height / 2);
  await page.mouse.down();
  await page.mouse.move(12, 12, { steps: 4 });
  await page.mouse.up();
  await page.waitForFunction(() => {
    const rect = globalThis.__requireFixtureValue(document.querySelector('#bh-panel')).getBoundingClientRect();
    return rect.left <= 10 && rect.top <= 10;
  });

  const dragged = globalThis.__requireFixtureValue(await panel.boundingBox());
  assert.ok(dragged.x <= 10, `expected drag to clamp near the left edge, got ${dragged.x}`);
  assert.ok(dragged.y <= 10, `expected drag to clamp near the top edge, got ${dragged.y}`);

  const beforeButton = globalThis.__requireFixtureValue(await panel.boundingBox());
  await page.getByRole('button', { name: 'Element', exact: true }).click();
  const afterButton = globalThis.__requireFixtureValue(await panel.boundingBox());
  assert.equal(afterButton.x, beforeButton.x, 'using a header button must not move the panel horizontally');
  assert.equal(afterButton.y, beforeButton.y, 'using a header button must not move the panel vertically');

  await moveControl.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => {
    const rect = globalThis.__requireFixtureValue(document.querySelector('#bh-panel')).getBoundingClientRect();
    return rect.left > 300 && rect.top > 200;
  });
  const dockedBottomRight = globalThis.__requireFixtureValue(await panel.boundingBox());
  assert.ok(dockedBottomRight.x > 300, 'ArrowRight should dock the panel on the right');
  assert.ok(dockedBottomRight.y > 200, 'ArrowDown should dock the panel at the bottom');

  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(() => {
    const rect = globalThis.__requireFixtureValue(document.querySelector('#bh-panel')).getBoundingClientRect();
    return rect.left <= 10 && rect.top <= 10;
  });
  const dockedTopLeft = globalThis.__requireFixtureValue(await panel.boundingBox());
  assert.ok(dockedTopLeft.x <= 10 && dockedTopLeft.y <= 10, 'arrow keys should dock the panel at the top-left');

  await page.keyboard.press('Home');
  await page.waitForFunction(() => {
    const rect = globalThis.__requireFixtureValue(document.querySelector('#bh-panel')).getBoundingClientRect();
    return rect.left > 300 && rect.top > 200;
  });
  const reset = globalThis.__requireFixtureValue(await panel.boundingBox());
  assert.ok(reset.x > 300 && reset.y > 200, 'Home should reset the panel to bottom-right');

  await page.evaluate(() => {
    globalThis.__requireFixtureValue(document.querySelector<HTMLElement>('#bh-panel .h')).addEventListener('pointerdown', (event) => {
      globalThis.__testPanelPointerId = event.pointerId;
    }, { once: true });
  });
  const cancelTitle = globalThis.__requireFixtureValue(await page.locator('#bh-panel .ttl').boundingBox());
  await page.mouse.move(cancelTitle.x + cancelTitle.width / 2, cancelTitle.y + cancelTitle.height / 2);
  await page.mouse.down();
  await page.mouse.move(100, 100, { steps: 2 });
  await page.evaluate(() => {
    globalThis.__requireFixtureValue(document.querySelector('#bh-panel .h')).dispatchEvent(new PointerEvent('pointercancel', {
      bubbles: true,
      pointerId: globalThis.__testPanelPointerId,
    }));
  });
  await page.mouse.up();
  await page.waitForFunction(() => {
    const rect = globalThis.__requireFixtureValue(document.querySelector('#bh-panel')).getBoundingClientRect();
    return rect.left > 300 && rect.top > 200;
  });

  await moveControl.click();
  await page.waitForFunction(() => {
    const rect = globalThis.__requireFixtureValue(document.querySelector('#bh-panel')).getBoundingClientRect();
    return rect.left <= 10 && rect.top > 200;
  });
  await moveControl.focus();
  await page.keyboard.press('Home');

  await moveControl.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(() => localStorage.length > 0);
  await page.reload({ waitUntil: 'networkidle' });
  await injectAnnotator(page);
  const restored = globalThis.__requireFixtureValue(await page.locator('#bh-panel').boundingBox());
  assert.ok(restored.x <= 10 && restored.y <= 10, 'saved panel placement should survive reinjection');

  const viewport = { width: 420, height: 300 };
  await page.setViewportSize(viewport);
  await page.waitForFunction(() => {
    const rect = globalThis.__requireFixtureValue(document.querySelector('#bh-panel')).getBoundingClientRect();
    return rect.right <= innerWidth - 7 && rect.bottom <= innerHeight - 7;
  });
  assertInsideViewport(globalThis.__requireFixtureValue(await page.locator('#bh-panel').boundingBox()), viewport);

  assert.ok(await header.isVisible());
  await context.close();
});

test('opens and cancels element and text capture editors without saving or leaving a mark', { timeout: 30_000 }, async (t) => {
  const demo = await startDemoServer(0);
  const browser = await firefox.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await demo.close();
  });
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 900, height: 600 } });
  page.setDefaultTimeout(5_000);
  await addBrowserFixture(page, () => {
    globalThis.browser = { ...createBrowserFixture(),
      storage: { local: { async get() { return {}; }, async set() {} } },
      runtime: { ...createBrowserFixture().runtime, async sendMessage() { return { ok: false }; } },
    };
  });
  await page.goto(demo.origin, { waitUntil: 'networkidle' });
  await injectAnnotator(page);

  const captureButton = page.getByRole('button', { name: 'Publish release' });
  const captureBox = globalThis.__requireFixtureValue(await captureButton.boundingBox());
  await captureButton.click();
  const elementDialog = page.getByRole('dialog', { name: 'Add annotation' });
  assert.ok(await elementDialog.isVisible());
  assert.equal(await page.getByLabel('Annotation note').getAttribute('placeholder'), 'Note for this element…');
  assert.equal(await page.getByLabel('Annotation note').inputValue(), '');
  assert.match(await elementDialog.locator('.bh-primary').innerText(), /find by:/);
  assert.match(await elementDialog.locator('.bh-fallback').innerText(), /dom-path fallback:/);
  const elementBox = globalThis.__requireFixtureValue(await elementDialog.boundingBox());
  assertInsideViewport(elementBox, { width: 900, height: 600 });
  assert.ok(Math.abs(elementBox.x - Math.max(8, Math.min(captureBox.x + captureBox.width / 2, 900 - elementBox.width - 8))) < 2);
  assert.ok(Math.abs(elementBox.y - Math.max(8, Math.min(captureBox.y + captureBox.height / 2, 600 - elementBox.height - 8))) < 2);
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Annotation note');
  await page.keyboard.press('Escape');
  assert.ok(await elementDialog.isHidden());
  assert.equal(await page.evaluate(() => globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items.length), 0);

  await page.getByRole('button', { name: 'Element', exact: true }).click();
  await page.evaluate(() => {
    const target = globalThis.__requireFixtureValue(Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Publish release'));
    const range = document.createRange();
    range.selectNodeContents(globalThis.__requireFixtureValue(target.firstChild));
    const selection = globalThis.__requireFixtureValue(window.getSelection());
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  const textDialog = page.getByRole('dialog', { name: 'Add annotation' });
  await textDialog.waitFor({ state: 'visible' });
  assert.equal(await page.getByLabel('Annotation note').getAttribute('placeholder'), 'Note for this text…');
  assert.equal(await page.getByLabel('Annotation note').inputValue(), '');
  assert.match(await textDialog.locator('.bh-primary').innerText(), /find by:/);
  assert.match(await textDialog.locator('.bh-fallback').innerText(), /Text: "Publish release"/);
  const textBox = globalThis.__requireFixtureValue(await textDialog.boundingBox());
  assertInsideViewport(textBox, { width: 900, height: 600 });
  // This selection's range collapses when wrapped; its existing position is clamped to the margin.
  assert.equal(textBox.x, 8);
  assert.equal(textBox.y, 8);
  assert.equal(await page.locator('mark[data-bh-anno-id]').count(), 1);
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Annotation note');
  await page.keyboard.press('Escape');
  assert.ok(await textDialog.isHidden());
  assert.equal(await page.locator('mark[data-bh-anno-id]').count(), 0);
  assert.equal(await page.evaluate(() => globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items.length), 0);

  await page.evaluate(() => {
    const target = globalThis.__requireFixtureValue(Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Publish release'));
    target.normalize();
    const range = document.createRange();
    range.setStart(globalThis.__requireFixtureValue(target.firstChild), 0);
    range.setEnd(globalThis.__requireFixtureValue(target.firstChild), 7);
    const selection = globalThis.__requireFixtureValue(window.getSelection());
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await textDialog.waitFor({ state: 'visible' });
  await page.getByLabel('Annotation note').fill('Shorten the release label.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  assert.deepEqual(await page.evaluate(() => {
    const item = globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items[0];
    return { id: item.id, type: item.type, text: item.text, note: item.note };
  }), { id: 1, type: 'text', text: 'Publish', note: 'Shorten the release label.' });
  assert.equal(await page.locator('mark[data-bh-anno-id="1"]').count(), 1);
});

test('keeps multi-digit pins readable and stacks comments on the same component', { timeout: 30_000 }, async (t) => {
  const demo = await startDemoServer(0);
  const browser = await firefox.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await demo.close();
  });
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.goto(demo.origin);
  await evaluateBrowserFixture(page, () => {
    document.body.style.overflowWrap = 'anywhere';
    const target = document.createElement('div');
    target.id = 'pin-target';
    target.style.cssText = 'position:absolute;left:60px;top:60px;width:200px;height:200px';
    document.body.appendChild(target);
    const items = [9, 10, 15, 100].map((id) => ({
      id, selector: '#pin-target', note: `Comment ${id}`,
      type: id === 15 ? 'text' : 'element',
    }));
    globalThis.browser = { ...createBrowserFixture(),
      storage: { local: {
        async get(key) { return key.includes(':collection:v1:') ? { [key]: items } : {}; },
        async set() {},
      } },
      runtime: { ...createBrowserFixture().runtime, async sendMessage() { return { ok: false }; } },
    };
  });
  await injectAnnotator(page);

  async function assertReadableStack() {
    const pins = await page.locator('.bh-pin').evaluateAll((nodes) => nodes.map((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = range.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      return { id: node.textContent, x: box.x, y: box.y, right: box.right, bottom: box.bottom,
        textLeft: text.left, textRight: text.right, textBottom: text.bottom };
    }));
    assert.deepEqual(pins.map((pin) => pin.id), ['9', '10', '15', '100']);
    for (const [index, pin] of pins.entries()) {
      assert.ok(pin.textLeft >= pin.x && pin.textRight <= pin.right && pin.textBottom <= pin.bottom,
        `all digits of pin ${pin.id} must fit inside its marker`);
      if (index > 0) assert.ok(pin.y > pins[index - 1].bottom, 'comments on the same component must not overlap');
    }
    return pins;
  }
  const before = await assertReadableStack();
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.deepEqual(await assertReadableStack(), before, 'relayout must preserve the stack');
});

test('jumps to the matching page pin when an annotation number is activated', { timeout: 30_000 }, async (t) => {
  const demo = await startDemoServer(0);
  const browser = await firefox.launch({ headless: true });
  t.after(async () => { await browser.close(); await demo.close(); });
  const page = await browser.newPage({ viewport: { width: 900, height: 600 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(4_000);
  await page.goto(demo.origin);
  await evaluateBrowserFixture(page, () => {
    const target = document.createElement('p');
    target.id = 'far-target'; target.textContent = 'Far away annotation target';
    target.style.cssText = 'position:absolute;top:1250px;left:100px';
    document.body.appendChild(target);
    document.body.style.minHeight = '3000px';
    const items = [
      { id: 88, selector: '#far-target', note: 'Completed note', piStatus: 'completed' },
      { id: 89, selector: '#missing-target', note: 'Position-only note', rect: {x: 100, y: 2400, w: 1, h: 1} },
      { id: 90, selector: '#far-target', note: 'Other page', pageKey: location.origin + '/elsewhere' },
    ];
    const fixture = createBrowserFixture();
    globalThis.browser = { ...fixture, storage: { local: {
      async get(key) { return key.includes(':collection:v1:') ? { [key]: items } : {}; },
      async set() {},
    } } };
  });
  await injectAnnotator(page);

  await page.getByRole('button', {name: 'Go to annotation 88', exact: true}).click();
  assert.ok(await page.locator('.bh-pin').filter({hasText: /^88$/}).evaluate(pin => {
    const box = pin.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight;
  }), 'clicking the completed annotation brings its pin into view');
  assert.equal(await page.getByRole('checkbox', {name: 'Annotation 88: Completed'}).isChecked(), true);

  await page.getByRole('button', {name: 'Go to annotation 89', exact: true}).press('Enter');
  assert.ok(await page.locator('.bh-pin').filter({hasText: /^89$/}).evaluate(pin => {
    const box = pin.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight;
  }), 'keyboard activation reaches the saved fallback pin');
  assert.ok(await page.getByRole('button', {name: 'Go to annotation 90', exact: true}).isDisabled());
  assert.equal(await page.getByRole('dialog', {name: 'Add annotation'}).count(), 0);
});

test('edits and persists a saved annotation note', { timeout: 30_000 }, async (t) => {
  const demo = await startDemoServer(0);
  const browser = await firefox.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await demo.close();
  });

  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  await addBrowserFixture(page, () => {
    const prefix = '__pi_web_annotator_edit_test__';
    globalThis.browser = { ...createBrowserFixture(),
      storage: {
        local: {
          async get(key) {
            const raw = localStorage.getItem(prefix + key);
            const value: unknown = raw === null ? undefined : JSON.parse(raw);
            return raw === null ? {} : {[key]: value};
          },
          async set(values) {
            for (const [key, value] of Object.entries(values)) {
              localStorage.setItem(prefix + key, JSON.stringify(value));
            }
          },
        },
      },
      runtime: { ...createBrowserFixture().runtime,
        async sendMessage(message) {
          if (!message || typeof message !== 'object' || !('type' in message)) return {ok: false};
          if (message.type === 'pi-web-annotator-health') {
            globalThis.__annotationHealthCalls = (globalThis.__annotationHealthCalls || 0) + 1;
            return { ok: true };
          }
          if (message.type === 'pi-web-annotator-consent') return { granted: true };
          if (message.type === 'pi-web-annotator-send' && 'job' in message && message.job && typeof message.job === 'object' && 'prompt' in message.job && typeof message.job.prompt === 'string') {
            globalThis.__lastAnnotationPrompt = message.job.prompt;
            return new Promise((resolve) => {
              globalThis.__finishAnnotationSend = () => resolve({ ok: true, status: 'sent' });
            });
          }
          return { ok: false };
        },
      },
    };
  });

  await page.goto(demo.origin, { waitUntil: 'networkidle' });
  await injectAnnotator(page);

  await page.getByRole('button', { name: 'Publish release' }).click();
  await page.getByLabel('Annotation note').fill('Use the approved release copy.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const healthCallsBeforeEdit = await page.evaluate(() => globalThis.__annotationHealthCalls || 0);
  const editButton = page.getByRole('button', { name: 'Edit annotation 1' });
  const editBox = globalThis.__requireFixtureValue(await editButton.boundingBox());
  await editButton.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit annotation' });
  assert.ok(await dialog.isVisible());
  assert.equal(await page.getByLabel('Annotation note').inputValue(), 'Use the approved release copy.');
  assert.equal(await page.getByLabel('Annotation note').getAttribute('placeholder'), 'Edit annotation note…');
  const viewport = globalThis.__requireFixtureValue(page.viewportSize());
  await page.waitForFunction(({ anchor, viewport }) => {
    const box = globalThis.__requireFixtureValue(document.querySelector('#bh-input')).getBoundingClientRect();
    return Math.abs(box.x - Math.max(8, Math.min(anchor.x, viewport.width - box.width - 8))) < 2
      && Math.abs(box.y - Math.max(8, Math.min(anchor.y + anchor.height, viewport.height - box.height - 8))) < 2;
  }, { anchor: editBox, viewport });
  const dialogBox = globalThis.__requireFixtureValue(await dialog.boundingBox());
  assert.ok(Math.abs(dialogBox.x - Math.max(8, Math.min(editBox.x, viewport.width - dialogBox.width - 8))) < 2);
  assert.ok(Math.abs(dialogBox.y - Math.max(8, Math.min(editBox.y + editBox.height, viewport.height - dialogBox.height - 8))) < 2);
  assert.match(await dialog.locator('.bh-primary').innerText(), /find by:/);
  assert.match(await dialog.locator('.bh-fallback').innerText(), /dom-path fallback:/);
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Annotation note');
  assert.equal(await page.getByRole('button', { name: 'Save and send' }).isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Send to Pi' }).isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Send annotation 1 to Pi' }).isDisabled(), true);
  await page.waitForFunction((previousCount) => (globalThis.__annotationHealthCalls || 0) > previousCount, healthCallsBeforeEdit);
  assert.equal(await page.getByRole('button', { name: 'Send to Pi' }).isDisabled(), true, 'polling must not re-enable send while editing');
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press('Tab');
    const focusedName = await page.evaluate(() => {
      const active = document.activeElement;
      return active?.getAttribute('aria-label') || active?.textContent?.trim() || '';
    });
    assert.doesNotMatch(focusedName, /^Send(?: annotation| to Pi)/);
  }
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Edit annotation 1');

  await page.keyboard.press('Enter');
  await page.getByLabel('Annotation note').fill('Use the final approved release copy.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Edit annotation 1');

  assert.equal(await page.evaluate(() => globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items[0].note), 'Use the final approved release copy.');
  await page.waitForFunction((expected) => {
    for (let index = 0; index < localStorage.length; index += 1) {
      if ((localStorage.getItem(localStorage.key(index) || '') || '').includes(expected)) return true;
    }
    return false;
  }, 'Use the final approved release copy.');
  await page.reload({ waitUntil: 'networkidle' });
  await injectAnnotator(page);
  assert.equal(await page.evaluate(() => globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items[0].note), 'Use the final approved release copy.');
  assert.ok(await page.getByText('Use the final approved release copy.', { exact: true }).isVisible());

  await page.getByRole('button', { name: 'Edit annotation 1' }).click();
  await page.getByLabel('Annotation note').fill('This stale edit must not be saved.');
  await page.evaluate(() => { globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items[0].piStatus = 'sent'; });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  assert.equal(await page.evaluate(() => globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items[0].note), 'Use the final approved release copy.');
  assert.match(await page.getByRole('alert', {name: 'Annotation storage'}).innerText(), /Not saved.*changed in another tab/);
  assert.equal(await page.getByLabel('Annotation note').inputValue(), 'This stale edit must not be saved.');
  await page.getByRole('button', {name: 'Cancel', exact: true}).click();
  await page.getByRole('button', {name: 'Reload saved annotations'}).click();
  await page.getByRole('alert', {name: 'Annotation storage'}).waitFor({state: 'hidden'});

  for (const status of ['sent', 'in_progress', 'completed'] as const) {
    await page.evaluate((nextStatus) => {
      globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items[0].piStatus = nextStatus;
      const state = globalThis.__requireFixtureValue(globalThis.__piWebAnnotator); if (!state.activate) throw new Error('Missing activate API'); state.activate();
    }, status);
    assert.equal(await page.getByRole('button', { name: 'Edit annotation 1' }).isDisabled(), true, `${status} annotations must not be editable`);
  }

  await page.evaluate(() => {
    const item = globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items[0];
    item.piStatus = 'pending';
    delete item.piJobId;
    const state = globalThis.__requireFixtureValue(globalThis.__piWebAnnotator); if (!state.activate) throw new Error('Missing activate API'); state.activate();
  });
  await page.getByRole('button', { name: 'Send annotation 1 to Pi' }).click();
  await page.waitForFunction(() => globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items[0].piStatus === 'sending');
  await page.waitForFunction(() => typeof globalThis.__lastAnnotationPrompt === 'string' && typeof globalThis.__finishAnnotationSend === 'function');
  assert.match(required(await page.evaluate(() => globalThis.__lastAnnotationPrompt)), /Use the final approved release copy\./);
  assert.equal(await page.getByRole('button', { name: 'Edit annotation 1' }).isDisabled(), true, 'an annotation being sent must not be editable');
  await page.evaluate(() => globalThis.__requireFixtureValue(globalThis.__finishAnnotationSend)());
  await page.waitForFunction(() => globalThis.__requireFixtureValue(globalThis.__piWebAnnotator).items[0].piStatus === 'sent');

  await context.close();
});
