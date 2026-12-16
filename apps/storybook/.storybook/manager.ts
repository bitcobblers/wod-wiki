import {
  addons,
  internal_checklistStore,
  internal_universalChecklistStore,
} from 'storybook/manager-api';
import { create } from 'storybook/theming/create';

/**
 * Compact Executable Fence brand mark + wordmark SVG data URI matching
 * `apps/playground/public/images/wod-wiki-logo-light.svg` so the Storybook
 * sidebar header renders crisply in both `storybook dev` and `storybook build`
 * without requiring static public assets.
 */
const WOD_WIKI_BRAND_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 212 36" width="160" height="27">',
  '<rect x="0" y="2" width="32" height="32" rx="8" fill="#49698d"/>',
  '<rect x="0.5" y="2.5" width="31" height="31" rx="7.5" fill="none" stroke="#fcfbf8" stroke-opacity="0.16" stroke-width="1"/>',
  '<g transform="translate(3.2 5.2) scale(0.8)">',
  '<path d="M10.5 6.5H7a1.5 1.5 0 0 0-1.5 1.5v16A1.5 1.5 0 0 0 7 25.5h3.5" fill="none" stroke="#fcfbf8" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"/>',
  '<path d="M21.5 6.5H25a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5h-3.5" fill="none" stroke="#fcfbf8" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"/>',
  '<path d="M12.5 10.6a1.1 1.1 0 0 1 1.66-.95l7.9 4.86a1.15 1.15 0 0 1 0 1.98l-7.9 4.86a1.1 1.1 0 0 1-1.66-.95V10.6Z" fill="#d6e4f0"/>',
  '</g>',
  '<text x="42" y="25" font-family="Geist Sans, Inter, system-ui, -apple-system, sans-serif" font-weight="800" font-size="21" letter-spacing="-0.6" fill="#2c2620">',
  'WOD<tspan font-family="JetBrains Mono, ui-monospace, SFMono-Regular, monospace" font-weight="600" font-size="18" letter-spacing="-0.3" fill="#49698d">.wiki</tspan>',
  '</text>',
  '</svg>',
].join('');

const wodWikiMineralTheme = create({
  base: 'light',
  brandTitle: 'WOD.wiki — Storybook',
  brandUrl: 'https://wod.wiki',
  brandImage: `data:image/svg+xml;utf8,${encodeURIComponent(WOD_WIKI_BRAND_SVG)}`,
  brandTarget: '_blank',

  // Mineral Slate primary & geological warm cream surfaces (DESIGN.md)
  colorPrimary: '#49698d',
  colorSecondary: '#49698d',

  appBg: '#f7f5f0',
  appContentBg: '#fcfbf8',
  appPreviewBg: '#f7f5f0',
  appHoverBg: '#ede9e2',
  appBorderColor: '#cdc5b8',
  appBorderRadius: 8,

  fontBase: '"Geist Sans", "SF Pro Display", system-ui, -apple-system, sans-serif',
  fontCode: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',

  textColor: '#2c2620',
  textInverseColor: '#fcfbf8',
  textMutedColor: '#6b5e52',

  barTextColor: '#6b5e52',
  barHoverColor: '#3d5c7a',
  barSelectedColor: '#49698d',
  barBg: '#fcfbf8',

  buttonBg: '#f7f5f0',
  buttonBorder: '#cdc5b8',
  booleanBg: '#ede9e2',
  booleanSelectedBg: '#fcfbf8',

  inputBg: '#fcfbf8',
  inputBorder: '#8f8070',
  inputTextColor: '#2c2620',
  inputBorderRadius: 8,
});

addons.setConfig({
  theme: wodWikiMineralTheme,
  layout: {
    // Dock Controls & a11y panel on the right by default so 375x812 mobile
    // viewports and tall dialogs get full vertical canvas height.
    panelPosition: 'right',
  },
  sidebar: {
    showRoots: true,
  },
});

// Hide the default Storybook 10 onboarding checklist widget cleanly once the
// manager checklist store finishes initializing.
void internal_universalChecklistStore
  .untilReady()
  .then(() => {
    internal_checklistStore.disable(true);
  })
  .catch(() => {
    // Ignore if checklist store is unavailable in headless/custom environments.
  });
