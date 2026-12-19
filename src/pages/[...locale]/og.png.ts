import type { APIRoute } from "astro";
import config from "@/config";
import { getStaticLocalePaths, useTranslations } from "@/i18n";
import { renderOgCard } from "@/utils/generateOgImage";

export const getStaticPaths = () => getStaticLocalePaths();

export const GET: APIRoute = ({ props }) => {
  const t = useTranslations(props.locale);
  const hostname = new URL(config.site.url).hostname;
  return renderOgCard({
    eyebrow: props.locale === "ru" ? "Личный блог" : "Personal blog",
    title: t.site.title,
    description: t.site.description,
    titleSize: 68,
    footerLeft: config.site.author,
    footerRight: hostname,
  });
};
