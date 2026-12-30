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

// Match the homepage's 45rem reading column and keep the full image for HiDPI.
function panoramaImage() {
  return function walk(node) {
    if (node.tagName === 'img' && node.properties.src === '../../assets/vanadzor.jpg') {
      Object.assign(node.properties, {
        loading: 'eager',
        fetchpriority: 'high',
        widths: [400, 720, 960, 1200, 1440],
        sizes: 'min(45rem, 100vw - 2rem)',
      });
    }
    node.children?.forEach(walk);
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
  site: 'https://vanadzorguide.pages.dev',
  vite: {
    server: {
      proxy: {
        '^/api/(weather|airquality)$': {
          target: 'https://staging.vanadzorguide.pages.dev',
          changeOrigin: true,
        },
      },
    },
  },
  markdown: { processor: unified({ remarkPlugins: [headingAnchors], rehypePlugins: [externalLinks, panoramaImage] }) },
  integrations: [
    sitemap({ filter: (url) => !/\/adterms\/?$/.test(new URL(url).pathname) }),
    starlight({
      title: 'Гид по Ванадзору',
      titleDelimiter: '—',
      editLink: { baseUrl: 'https://github.com/etonawa/vanadzorguide/edit/main/' },
      favicon: '/favicon.svg?v=2',
      head: [
        { tag: 'link', attrs: { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon.png?v=2' } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png?v=2' } },
        { tag: 'link', attrs: { rel: 'manifest', href: '/site.webmanifest' } },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: 'Ванадзор' } },
        { tag: 'meta', attrs: { name: 'theme-color', media: '(prefers-color-scheme: light)', content: '#ffffff' } },
        { tag: 'meta', attrs: { name: 'theme-color', media: '(prefers-color-scheme: dark)', content: '#191919' } },
        ...(process.env.CF_PAGES_BRANCH && process.env.CF_PAGES_BRANCH !== 'main'
          ? [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' } }]
          : []),
      ],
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
