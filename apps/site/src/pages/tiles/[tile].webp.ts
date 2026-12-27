/** The part of a capture that a tile on the home page shows (lib/posters.ts), cut when the site is built. */
import type { APIRoute, GetStaticPaths } from "astro";
import sharp from "sharp";
import { content } from "../../lib/content.ts";
import { looksOf, type Look } from "../../lib/posters.ts";

export const getStaticPaths = (async () =>
  (await content()).plugins
    .flatMap(looksOf)
    .map((look) => ({ params: { tile: look.tile }, props: { look } }))) satisfies GetStaticPaths;

export const GET: APIRoute<{ look: Look }> = async ({ props }) => {
  const { file, rect } = props.look;
  const cut = sharp(file).extract({ left: rect.x, top: rect.y, width: rect.w, height: rect.h });
  const webp = await cut.webp({ lossless: true }).toBuffer();
  return new Response(new Uint8Array(webp), { headers: { "Content-Type": "image/webp" } });
};
