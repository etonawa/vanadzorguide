import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  integrations: [
    starlight({
      title: 'Гид по Ванадзору',
      defaultLocale: 'root',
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
        {
          label: 'Справочник',
          collapsed: true,
          items: [
            'contacts',
            'contacts/government',
            'contacts/medicine',
            'contacts/services',
            'contacts/leisure',
            'contacts/food',
            'contacts/hotels',
            'contacts/transport',
            'contacts/other',
          ],
        },
        'changes',
      ],
    }),
  ],
});
