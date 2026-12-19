import type { Locale } from "@/i18n";

export interface NordSwatch {
  name: string;
  hex: string;
  label: string;
}

export interface ThanksLink {
  label: string;
  domain: string;
  href: string;
}

export interface ThanksCreditItem {
  id:
    | "astro"
    | "astropaper"
    | "cloudflare"
    | "github"
    | "nord"
    | "m3"
    | "audius"
    | "zed"
    | "ai"
    | "microsoft";
  name: string;
  role: string;
  description: string;
  href?: string;
  domain?: string;
  links?: ThanksLink[];
  featured?: boolean;
  subCredit?: Omit<ThanksCreditItem, "featured" | "subCredit">;
}

export interface ThanksSection {
  number: string;
  title: string;
  description: string;
  items: ThanksCreditItem[];
}

export interface ThanksPageContent {
  metaTitle: string;
  metaDescription: string;
  eyebrow: string;
  title: string;
  intro: string;
  visitLabel: string;
  copyHexHint: string;
  copiedLabel: string;
  copyHexAria: (name: string, hex: string) => string;
  closingText: string;
  closingAbout: string;
  closingPosts: string;
  sections: ThanksSection[];
}

export const NORD_SWATCHES: NordSwatch[] = [
  { name: "Polar Night", hex: "#2e3440", label: "nord0" },
  { name: "Night Slate", hex: "#3b4252", label: "nord1" },
  { name: "Steel", hex: "#4c566a", label: "nord3" },
  { name: "Snow Storm", hex: "#eceff4", label: "nord6" },
  { name: "Glacier", hex: "#8fbcbb", label: "nord7" },
  { name: "Frost", hex: "#88c0d0", label: "nord8" },
  { name: "Sky", hex: "#81a1c1", label: "nord9" },
  { name: "Deep Frost", hex: "#5e81ac", label: "nord10" },
  { name: "Aurora Red", hex: "#bf616a", label: "nord11" },
  { name: "Aurora Gold", hex: "#ebcb8b", label: "nord13" },
  { name: "Aurora Green", hex: "#a3be8c", label: "nord14" },
  { name: "Aurora Plum", hex: "#b48ead", label: "nord15" },
];

export const THANKS_CONTENT: Record<Locale, ThanksPageContent> = {
  ru: {
    metaTitle: "Проекты и инструменты, повлиявшие на этот блог",
    metaDescription: "Благодарности",
    eyebrow: "Благодарности · 10 проектов",
    title: "Проекты и инструменты, повлиявшие на этот блог",
    intro:
      "Небольшая коллекция платформ, тем, идей и помощников, на которых держится этот тихий уголок в сети.",
    visitLabel: "Открыть",
    copyHexHint: "Нажмите на цвет, чтобы скопировать HEX",
    copiedLabel: "Скопировано",
    copyHexAria: (name, hex) => `Скопировать цвет ${name} (${hex})`,
    closingText:
      "Хотите узнать больше о том, как всё здесь устроено, или просто почитать?",
    closingAbout: "Обо мне",
    closingPosts: "Все посты",
    sections: [
      {
        number: "01",
        title: "Основа и хостинг",
        description: "То, на чём сайт собирается, хранится и живёт.",
        items: [
          {
            id: "astro",
            name: "Astro",
            role: "Фреймворк",
            description:
              "Невероятно крутой фреймворк с потрясающей производительностью и удобством.",
            href: "https://astro.build/",
            domain: "astro.build",
            featured: true,
            subCredit: {
              id: "astropaper",
              name: "AstroPaper",
              role: "Стартовая тема",
              description:
                "Крутейшая тема для Astro — благодаря ей разработка не заняла месяцы.",
              href: "https://astro-paper.pages.dev/",
              domain: "astro-paper.pages.dev",
            },
          },
          {
            id: "cloudflare",
            name: "Cloudflare",
            role: "Хостинг и сеть",
            description: "Без него было бы дорого и сложно держать блог.",
            href: "https://cloudflare.com/",
            domain: "cloudflare.com",
          },
          {
            id: "github",
            name: "GitHub",
            role: "Хранение кода",
            description:
              "Великая платформа, где я сохраняю исходный код и историю изменений своего сайта.",
            href: "https://github.com/",
            domain: "github.com",
          },
        ],
      },
      {
        number: "02",
        title: "Цвета, звук и ремесло",
        description: "Эстетика, музыкальное настроение и рабочая среда.",
        items: [
          {
            id: "nord",
            name: "Nord",
            role: "Цветовая схема",
            description:
              "Благодаря этой цветовой схеме сайт выглядит лампово и красиво.",
            href: "https://nordtheme.com/",
            domain: "nordtheme.com",
            featured: true,
          },
          {
            id: "m3",
            name: "Material 3 Expressive",
            role: "Дизайн-система",
            description: "За умопомрачительный дизайн.",
            href: "https://m3.material.io/",
            domain: "m3.material.io",
            featured: true,
          },
          {
            id: "audius",
            name: "Audius",
            role: "Музыка",
            description:
              "Крутецкая децентрализованная платформа с открытым API для встраивания музыки.",
            href: "https://audius.co/",
            domain: "audius.co",
          },
          {
            id: "zed",
            name: "Zed",
            role: "Редактор кода",
            description:
              "Отличный редактор кода с невероятно крутым комьюнити.",
            href: "https://zed.dev/",
            domain: "zed.dev",
          },
        ],
      },
      {
        number: "03",
        title: "Помощники и искра",
        description: "То, что ускоряет поиск решений и поддерживает задор.",
        items: [
          {
            id: "ai",
            name: "Нейросети",
            role: "Подсказки и поиск",
            description:
              "Стоит отдать дань Gemini и ChatGPT: без них я бы гораздо дольше искал решения.",
            links: [
              {
                label: "Gemini",
                domain: "gemini.google.com",
                href: "https://gemini.google.com/",
              },
              {
                label: "ChatGPT",
                domain: "chatgpt.com",
                href: "https://chatgpt.com/",
              },
            ],
          },
          {
            id: "microsoft",
            name: "Microsoft",
            role: "Особая благодарность",
            description:
              "За прекрасные обновления в рамках инициативы Windows K2, подпитавшие мой энтузиазм.",
            href: "https://microsoft.com/",
            domain: "microsoft.com",
          },
        ],
      },
    ],
  },
  en: {
    metaTitle: "Projects and tools that shaped this blog",
    metaDescription: "Thanks",
    eyebrow: "Credits · 10 projects",
    title: "Projects and tools that shaped this blog",
    intro:
      "A small collection of platforms, themes, ideas, and quiet helpers this little corner rests on.",
    visitLabel: "Visit",
    copyHexHint: "Click any swatch to copy its hex",
    copiedLabel: "Copied",
    copyHexAria: (name, hex) => `Copy ${name} (${hex})`,
    closingText: "Curious about the person behind the blog, or ready to read?",
    closingAbout: "About me",
    closingPosts: "All Posts",
    sections: [
      {
        number: "01",
        title: "Foundation & Hosting",
        description: "What builds, stores, and serves every page.",
        items: [
          {
            id: "astro",
            name: "Astro",
            role: "Framework",
            description:
              "An incredible framework with amazing performance and developer ergonomics.",
            href: "https://astro.build/",
            domain: "astro.build",
            featured: true,
            subCredit: {
              id: "astropaper",
              name: "AstroPaper",
              role: "Starter theme",
              description:
                "An awesome theme for Astro—thanks to it, building this didn't take months.",
              href: "https://astro-paper.pages.dev/",
              domain: "astro-paper.pages.dev",
            },
          },
          {
            id: "cloudflare",
            name: "Cloudflare",
            role: "Hosting & Edge",
            description:
              "Without it, hosting and running this blog would be far more expensive and complicated.",
            href: "https://cloudflare.com/",
            domain: "cloudflare.com",
          },
          {
            id: "github",
            name: "GitHub",
            role: "Source control",
            description:
              "A great platform where I keep the source code and revision history of this site.",
            href: "https://github.com/",
            domain: "github.com",
          },
        ],
      },
      {
        number: "02",
        title: "Color, Sound & Craft",
        description: "The palette, soundtrack, and daily workshop.",
        items: [
          {
            id: "nord",
            name: "Nord",
            role: "Color scheme",
            description:
              "Thanks to this color scheme, the site looks cozy and clean.",
            href: "https://nordtheme.com/",
            domain: "nordtheme.com",
            featured: true,
          },
          {
            id: "m3",
            name: "Material 3 Expressive",
            role: "Design system",
            description: "For the mind-blowing design.",
            href: "https://m3.material.io/",
            domain: "m3.material.io",
            featured: true,
          },
          {
            id: "audius",
            name: "Audius",
            role: "Music",
            description:
              "A neat decentralized platform with an open API for embedding music.",
            href: "https://audius.co/",
            domain: "audius.co",
          },
          {
            id: "zed",
            name: "Zed",
            role: "Code editor",
            description:
              "A great code editor with a genuinely awesome community.",
            href: "https://zed.dev/",
            domain: "zed.dev",
          },
        ],
      },
      {
        number: "03",
        title: "Helpers & Spark",
        description: "What sped up answers and kept momentum going.",
        items: [
          {
            id: "ai",
            name: "AI Assistants",
            role: "Research & pairing",
            description:
              "Credit goes to Gemini and ChatGPT: without them, finding solutions would have taken much longer.",
            links: [
              {
                label: "Gemini",
                domain: "gemini.google.com",
                href: "https://gemini.google.com/",
              },
              {
                label: "ChatGPT",
                domain: "chatgpt.com",
                href: "https://chatgpt.com/",
              },
            ],
          },
          {
            id: "microsoft",
            name: "Microsoft",
            role: "Special mention",
            description:
              "For the wonderful updates under the Windows K2 initiative that kept fueling my enthusiasm.",
            href: "https://microsoft.com/",
            domain: "microsoft.com",
          },
        ],
      },
    ],
  },
};
