/**
 * Images as styled lines, for the terminal only: the graphical clients show images themselves.
 * An image is one line with an `image` slot, whose alt text stands in where the client cannot
 * draw one (pi, a terminal without images); its path is `link` lines under it. An item with no
 * source is a picture the terminal cannot draw: its filename stands in its place.
 */
import { blank, clamp, line, span, type Line } from "@agents/kit-core/lines.ts";
import type { ImageGalleryTerminal, ImageItem } from "./contract.ts";
import { fileUrl, fitImage } from "./internal.ts";

/** The dim rows a picture's own line is replaced with when there is no picture to draw. */
const words = (text: string, room: number): Line[] =>
  clamp(text, room).map((row) => line([span(row, { role: "dim" })]));

/**
 * An item's path, as a dim link, or as a label over the full path it copies. A bare path is the
 * link's own words; a labelled one puts the action first and leaves the path as plain text.
 */
const linkRows = (image: ImageItem, room: number): Line[] => {
  if (!image.path) return [];
  const href = fileUrl(image.path);
  if (!image.linkLabel) {
    const path = clamp(image.path, room);
    return [
      blank(),
      ...path.map((row): Line => ({
        spans: [span(row, { role: "dim" })],
        slot: { kind: "link", href },
      })),
    ];
  }
  return [
    blank(),
    ...clamp(image.linkLabel, room).map((row): Line => ({
      spans: [span(row, { role: "link", underline: true })],
      slot: { kind: "link", href },
    })),
    ...words(image.path, room),
  ];
};

/**
 * Draws images at their aspect ratios, a blank row between parts, each with its path below it.
 * `columns` is the room for the lines too.
 */
export function imageGallery(gallery: ImageGalleryTerminal): Line[] {
  const { images, caption } = gallery;
  const room = Math.max(1, Math.floor(gallery.columns));
  const parts: Line[][] = [];
  if (caption) parts.push(clamp(caption, room).map((row) => line([span(row, { role: "dim" })])));
  for (const image of images) {
    const rows: Line[] = image.source
      ? [
          {
            spans: [span(image.alt, { role: "dim" })],
            ...(image.press === undefined ? {} : { hit: image.press }),
            slot: {
              kind: "image",
              source: image.source,
              ...fitImage(image.size, gallery),
              alt: image.alt,
            },
          },
        ]
      : words(image.alt, room);
    rows.push(...linkRows(image, room));
    parts.push(rows);
  }
  return parts.flatMap((part, i) => (i ? [blank(), ...part] : part));
}
