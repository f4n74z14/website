import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import config from "@/config";
import { getContentLocale, getLocaleParam, useTranslations } from "@/i18n";
import { formatLocalizedDate } from "@/utils/date";
import { getPostSlug } from "@/utils/getPostPaths";
import { postFilter } from "@/utils/postFilter";
import { renderOgCard } from "@/utils/generateOgImage";

export async function getStaticPaths() {
  if (!config.features.dynamicOgImage) {
    return [];
  }

  const posts = await getCollection("posts").then(p =>
    p.filter(post => postFilter(post) && !post.data.ogImage)
  );

  return posts.map(post => {
    const locale = getContentLocale(post);
    return {
      params: {
        locale: getLocaleParam(locale),
        slug: getPostSlug(post.id, post.filePath),
      },
      props: { post, locale },
    };
  });
}

export const GET: APIRoute = async ({ props }) => {
  if (!config.features.dynamicOgImage) {
    return new Response(null, { status: 404, statusText: "Not found" });
  }

  const t = useTranslations(props.locale);
  const { title, description, author, pubDatetime, modDatetime, timezone } =
    props.post.data;
  const dateSource =
    modDatetime && modDatetime > pubDatetime ? modDatetime : pubDatetime;
  const { formatted } = formatLocalizedDate(
    dateSource,
    props.locale,
    timezone,
    config.site.timezone
  );

  return renderOgCard({
    eyebrow: t.site.title,
    title,
    description,
    titleSize: 58,
    footerLeft: `${author} · ${formatted}`,
    footerRight: new URL(config.site.url).hostname,
  });
};
