import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';

import { importSrcModule, renderComponent } from './support/renderComponent.ts';

for (const file of ['papers/PaperSearch', 'authentication/LoginForm', 'authentication/SignupForm']) {
  test(`${file}: the decorative glows let clicks through to the buttons under them`, async () => {
    // catches: a glow lying over a button and taking its clicks, which made Search work only with Enter
    const { default: Component } = await importSrcModule<{ default: React.ComponentType }>(`components/${file}.tsx`);
    const glows = renderComponent(React.createElement(Component)).match(/<div class="[^"]*blur-3xl[^"]*"><\/div>/g) ?? [];
    assert.equal(glows.length, 2);
    for (const glow of glows) assert.match(glow, /\bpointer-events-none\b/);
  });
}
