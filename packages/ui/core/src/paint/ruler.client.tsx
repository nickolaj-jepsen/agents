/**
 * An empty `Client` surface module that measures the columns a site was given. A `ui.render` event
 * at the prompt's hint does not say them: its `viewport` is the whole terminal's, and in fullscreen
 * a cell beside the prompt (`BesidePrompt`: a pet, a meter) takes its columns out of the footer's.
 * A `Client` is told its region as it is laid out, so this one posts the width to the hooks module
 * (`ui.message`), which `measuredWidthOf` reads. The build bundles it to `dist/kit-ruler.js`
 * (`measuredRow` names it there).
 */
import type { ClientModule } from "claude-code";

/** The width the hooks module drew with; 0 before any was measured. */
export type RulerProps = { known: number };

const Ruler: ClientModule<RulerProps> = ({ known }, surface) => {
  // 0 is a region not laid out yet. A width already known is not posted, so the redraw a post
  // brings about does not bring the next.
  if (surface.columns > 0 && surface.columns !== known) surface.post({ columns: surface.columns });
  const { Box } = surface.elements;
  return <Box />;
};

export default Ruler;
