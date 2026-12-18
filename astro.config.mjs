import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import sitemap from '@astrojs/sitemap';
import { unified } from '@astrojs/markdown-remark';

// Shorten URL labels at build time, leaving destinations and custom captions intact.
function compactUrlLabels() {
  return function walk(node) {
    if (node.tagName === 'a' && /^https?:\/\//i.test(node.properties.href)) {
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
  markdown: { processor: unified({ rehypePlugins: [compactUrlLabels] }) },
  integrations: [
    sitemap({ filter: (url) => !/\/adrules\/?$/.test(new URL(url).pathname) }),
    starlight({
      title: 'Гид по Ванадзору',
      defaultLocale: 'root',
      head: [{ tag: 'base', attrs: { target: '_blank' } }],
      customCss: ['./src/styles/guide.css'],
      locales: { root: { label: 'Русский', lang: 'ru' } },
      sidebar: [
        { label: 'Главная', link: '/' },
        {
          label: 'Знакомство с городом',
          items: ['city', 'moving', 'community'],
        },
        {
          label: 'Жизнь в Ванадзоре',
          items: [
            'housing',
            'utilities',
            'documents',
            'documents/social-card',
            'health',
            'children',
            'pets',
          ],
        },
        {
          label: 'Досуг и услуги',
          items: ['leisure', 'tourism', 'shopping', 'services', 'help'],
        },
        {
          label: 'Транспорт',
          items: ['transport', 'transport/minibuses', 'transport/directory'],
        },
        'changes',
      ],
    }),
  ],
});
