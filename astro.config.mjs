import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import sitemap from '@astrojs/sitemap';
import { unified } from '@astrojs/markdown-remark';

// Use the first standalone anchor as the heading ID. Keep additional aliases
// and leave numbered directory anchors on their original elements.
function headingAnchors() {
  return ({ children }) => {
    children.forEach((node, i) => {
      if (node.type !== 'heading') return;
      const anchor = children[i - 1];
      if (anchor?.type !== 'html') return;
      const divs = anchor.value.trim().split(/\r?\n/);
      const pattern = /^<div id="([a-z-]+)"><\/div>$/;
      if (!divs.every(div => pattern.test(div))) return;
      const [, id] = pattern.exec(divs.shift());
      anchor.value = divs.join('\n');
      node.data ??= {};
      node.data.hProperties ??= {};
      node.data.hProperties.id = id;
    });
  };
}

// Guide pages use relative links. Only external web links need a new tab.
function externalLinks() {
  return function walk(node) {
    if (node.tagName === 'a' && /^(?:https?:)?\/\//i.test(node.properties.href)) {
      node.properties.target = '_blank';
      node.properties.rel = [...new Set([...(node.properties.rel ?? []), 'noopener'])];
      let text = node;
      while (text.children?.length === 1) text = text.children[0];
      if (text.type === 'text' && text.value === node.properties.href) {
        text.value = text.value
          .replace(/^https?:\/\/(?:www\.)?/i, '')
          .replace(/\/$/, '')
          .replace(/\/ru$/, '');
      }
    }
    node.children?.forEach(walk);
  };
}

export default defineConfig({
  markdown: { processor: unified({ remarkPlugins: [headingAnchors], rehypePlugins: [externalLinks] }) },
  integrations: [
    sitemap({ filter: (url) => !/\/adrules\/?$/.test(new URL(url).pathname) }),
    starlight({
      title: 'Гид по Ванадзору',
      defaultLocale: 'root',
      routeMiddleware: './src/routeMiddleware.mjs',
      components: {
        Footer: './src/components/Footer.astro',
        MarkdownContent: './src/components/MarkdownContent.astro',
      },
      customCss: ['./src/styles/guide.css'],
      locales: { root: { label: 'Русский', lang: 'ru' } },
    }),
  ],
});
