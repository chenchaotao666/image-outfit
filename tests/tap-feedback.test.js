const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('buttons and navigators opt out of the native pale press background', () => {
  const root = path.resolve(__dirname, '../miniprogram');
  for (const file of fs.readdirSync(root, { recursive: true })) {
    if (!file.endsWith('.wxml')) continue;
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    // Template expressions inside quoted attributes can contain a greater-than sign.
    const controls = source.matchAll(/<(button|navigator)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g);
    for (const [tag, type] of controls) {
      const hover = tag.match(/\shover-class=(["'])(.*?)\1/);
      assert.ok(hover?.[2] && hover[2] !== type + '-hover', file + ': ' + tag);
    }
  }
});
