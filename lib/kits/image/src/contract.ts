/** The image gallery's contract: its model, which only a terminal draws. No host imports. */
import type { ImageSource } from "@agents/kit-core/lines.ts";
import { modelFields } from "@agents/kit-core/manifest.ts";
import type { Props, Surface } from "@agents/kit-core/surfaces.ts";

export type ImageSize = { width: number; height: number };
export type ImageBox = { columns: number; rows: number };

export type ImageItem = {
  /** A stable address among this gallery's images. */
  key: string;
  /**
   * Inline PNG bytes, or a local PNG file for the terminal to read. Omitted for a format the
   * terminal cannot draw: its `alt` and its `path` stand in the picture's place.
   */
  source?: ImageSource;
  /** Pixel dimensions; null uses a 16:10 box until dimensions are known. */
  size: ImageSize | null;
  /** Fallback text where the terminal cannot draw images; the item's line without one. */
  alt: string;
  /** An absolute local path, drawn as a dim link below the image. */
  path?: string;
  /**
   * The words of that link, such as "Open original". The path is then dim text under the label,
   * for copying, instead of being the link itself.
   */
  linkLabel?: string;
  /**
   * The control the picture is: a press or a click on it runs the caller's `press` with this
   * `hit`. Only Claude's terminal draws a picture as a Button, so pi and any other drawing
   * ignore it; the engine's own focus and hover mark (a left bar) shows, the kit draws none.
   */
  press?: string;
};

/** The gallery's model: images at their aspect ratios, with their paths as links. */
export type ImageGallery = {
  images: readonly ImageItem[];
  /** Available terminal columns; the result never exceeds 255. */
  columns: number;
  /** Available terminal rows; the result never exceeds 255. @default 30 */
  rows?: number;
  /** Terminal cell height divided by its width. @default 2 */
  cellRatio?: number;
  /** Optional dim text above the gallery. */
  caption?: string;
};

/**
 * What a gallery needs of a host: `images`, which a graphical client does not give a mod (it
 * shows the image itself). pi has it through pi-tui's `Image`. No field is gated, so a terminal
 * that cannot draw a picture shows its alt text from the same props.
 */
export const imageNeeds = {} as const;

export const imageFields = modelFields<ImageGallery>()([
  "images",
  "columns",
  "rows",
  "cellRatio",
  "caption",
]);

/** The gallery as `On` surfaces are given it. */
export type ImageGalleryProps<On extends Surface> = Props<ImageGallery, typeof imageNeeds, On>;

/** What `imageGallery` is given on a terminal. */
export type ImageGalleryTerminal = ImageGalleryProps<"pi" | "claude-terminal">;
