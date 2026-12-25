// ../../packages/ui/core/src/paint/ruler.client.tsx
const Ruler = ({ known }, surface) => {
	if (surface.columns > 0 && surface.columns !== known) surface.post({ columns: surface.columns });
	const { Box } = surface.elements;
	return /* @__PURE__ */ h(Box, null);
};

export { Ruler as default };