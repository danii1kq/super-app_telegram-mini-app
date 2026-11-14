import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindBackButton } from './miniapp.ts';

test('native Back closes only the top dialog, then returns control to the screen', () => {
  const listeners = new Set<() => void>();
  const actions: string[] = [];
  let visible = false;
  const button = {
    show: () => { visible = true; }, hide: () => { visible = false; },
    onClick: (callback: () => void) => { listeners.add(callback); },
    offClick: (callback: () => void) => { listeners.delete(callback); },
  };
  const click = () => listeners.forEach(callback => callback());
  const stopScreen = bindBackButton(button, () => actions.push('screen'));
  const stopDialog = bindBackButton(button, () => actions.push('dialog'));
  assert.equal(listeners.size, 1);
  click();
  assert.deepEqual(actions, ['dialog']);
  stopDialog();
  assert.equal(visible, true);
  click();
  assert.deepEqual(actions, ['dialog', 'screen']);
  stopScreen();
  stopScreen();
  assert.equal(visible, false);
  assert.equal(listeners.size, 0);
  const stopAgain = bindBackButton(button, () => actions.push('remount'));
  click();
  stopAgain();
  assert.equal(actions.at(-1), 'remount');
  assert.equal(listeners.size, 0);
});
